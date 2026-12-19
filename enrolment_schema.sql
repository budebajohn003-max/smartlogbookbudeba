-- Smart Logbook — Student enrolment, course verification & registration approval
--
-- RUN THIS AFTER supabase_schema.sql in the Supabase SQL Editor.
-- It is idempotent: safe to re-run. It does NOT re-approve pending users on re-run.
--
-- What it adds:
--  - account_status on profiles (Pending / Approved / Rejected) + note
--  - courses (admin-managed catalogue)
--  - enrolments (student application + admin verification)
--  - RPCs for admin approval/course management and student enrolment submission
--  - RLS that blocks unapproved students from creating logbook entries

begin;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_type where typname = 'account_status') then
    create type public.account_status as enum ('Pending', 'Approved', 'Rejected');
  end if;
  if not exists (select 1 from pg_type where typname = 'enrolment_status') then
    create type public.enrolment_status as enum ('Pending', 'Approved', 'Rejected');
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Profiles: approval state
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists account_status public.account_status not null default 'Pending',
  add column if not exists account_status_note text;

comment on column public.profiles.account_status is 'Admin approval state for registration. New signups start Pending.';
comment on column public.profiles.account_status_note is 'Optional admin note when rejecting or approving a registration.';

-- Small meta table so the one-time backfill never re-runs on later migrations.
create table if not exists public.app_meta (
  key text primary key,
  value text not null
);

do $$
begin
  if not exists (select 1 from public.app_meta where key = 'enrolment_backfill_done') then
    insert into public.app_meta (key, value) values ('enrolment_backfill_done', now()::text);
    -- Existing accounts are already in use: mark them approved so nobody is locked out.
    update public.profiles set account_status = 'Approved' where account_status is distinct from 'Approved';
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Courses
-- ---------------------------------------------------------------------------
create table if not exists public.courses (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  name text not null,
  department text,
  description text,
  duration_months integer,
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint courses_code_key unique (code),
  constraint courses_code_length check (char_length(trim(code)) > 0),
  constraint courses_name_length check (char_length(trim(name)) > 0),
  constraint courses_duration_check check (duration_months is null or duration_months > 0)
);

comment on table public.courses is 'Admin-managed course catalogue used for student enrolment.';

-- ---------------------------------------------------------------------------
-- Enrolments
-- ---------------------------------------------------------------------------
create table if not exists public.enrolments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete restrict,
  status public.enrolment_status not null default 'Pending',
  reviewer_comment text,
  verified_by uuid references public.profiles(id) on delete set null,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint enrolments_student_course_key unique (student_id, course_id),
  constraint enrolments_review_fields_check check (
    (status = 'Pending' and verified_at is null and reviewer_comment is null)
    or (status in ('Approved', 'Rejected') and verified_at is not null)
  )
);

comment on table public.enrolments is 'Student course enrolment applications verified by an administrator.';
comment on column public.enrolments.status is 'Pending = submitted, Approved = verified, Rejected = needs another course/application.';

-- One verified course per student.
create unique index if not exists enrolments_one_approved_per_student
  on public.enrolments (student_id) where status = 'Approved';

create index if not exists courses_active_idx on public.courses (is_active, code);
create index if not exists enrolments_student_idx on public.enrolments (student_id);
create index if not exists enrolments_course_idx on public.enrolments (course_id);
create index if not exists enrolments_status_idx on public.enrolments (status);
create index if not exists profiles_account_status_idx on public.profiles (account_status);

-- ---------------------------------------------------------------------------
-- Timestamp maintenance
-- ---------------------------------------------------------------------------
drop trigger if exists set_courses_updated_at on public.courses;
create trigger set_courses_updated_at
before update on public.courses
for each row execute function public.set_updated_at();

drop trigger if exists set_enrolments_updated_at on public.enrolments;
create trigger set_enrolments_updated_at
before update on public.enrolments
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Default course + legacy enrolments (one-time only)
-- Keeps existing approved students able to submit logbooks.
-- ---------------------------------------------------------------------------
insert into public.courses (code, name, department, description, duration_months, is_active)
values (
  'GENERAL',
  'General Practical Training',
  null,
  'Default course for accounts created before the enrolment system was introduced.',
  null,
  true
)
on conflict (code) do nothing;

do $$
begin
  if not exists (select 1 from public.app_meta where key = 'enrolment_legacy_seed_done') then
    insert into public.app_meta (key, value) values ('enrolment_legacy_seed_done', now()::text);

    insert into public.enrolments (student_id, course_id, status, verified_at)
    select p.id, c.id, 'Approved', now()
    from public.profiles p
    cross join public.courses c
    where p.role = 'student'
      and c.code = 'GENERAL'
      and not exists (
        select 1 from public.enrolments e
        where e.student_id = p.id and e.status = 'Approved'
      )
    on conflict (student_id, course_id) do nothing;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.is_approved_registration()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.role = 'student'
      and p.account_status = 'Approved'
  );
$$;

create or replace function public.is_approved_student()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.role = 'student'
      and p.account_status = 'Approved'
      and exists (
        select 1 from public.enrolments e
        where e.student_id = p.id and e.status = 'Approved'
      )
  );
$$;

-- ---------------------------------------------------------------------------
-- RPC: student enrolment submission
-- ---------------------------------------------------------------------------
create or replace function public.submit_enrolment(p_course_id uuid)
returns public.enrolments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_status public.account_status;
  v_course_active boolean;
  v_existing public.enrolments;
  v_result public.enrolments;
begin
  if v_user is null then
    raise exception 'Authentication required.';
  end if;

  select account_status into v_status from public.profiles where id = v_user;
  if v_status is null or v_status <> 'Approved' then
    raise exception 'Your registration must be approved by an administrator before you can enrol in a course.';
  end if;

  select is_active into v_course_active from public.courses where id = p_course_id;
  if v_course_active is null then
    raise exception 'Course not found.';
  end if;
  if not v_course_active then
    raise exception 'This course is no longer open for enrolment.';
  end if;

  select * into v_existing
  from public.enrolments
  where student_id = v_user and course_id = p_course_id;

  if found then
    if v_existing.status = 'Approved' then
      raise exception 'You are already enrolled and verified in this course.';
    elsif v_existing.status = 'Pending' then
      return v_existing;
    else
      update public.enrolments
      set status = 'Pending',
          reviewer_comment = null,
          verified_by = null,
          verified_at = null,
          updated_at = now()
      where id = v_existing.id
      returning * into v_result;
      return v_result;
    end if;
  end if;

  insert into public.enrolments (student_id, course_id, status)
  values (v_user, p_course_id, 'Pending')
  returning * into v_result;

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPCs: admin registration approval
-- ---------------------------------------------------------------------------
create or replace function public.admin_set_account_status(
  target_user uuid,
  new_status public.account_status,
  new_note text default null
)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result public.profiles;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only administrators can approve registrations.';
  end if;
  if target_user = auth.uid() then
    raise exception 'You cannot change your own approval status.';
  end if;
  if new_status not in ('Approved', 'Rejected', 'Pending') then
    raise exception 'Invalid approval status.';
  end if;

  update public.profiles
  set account_status = new_status,
      account_status_note = nullif(trim(coalesce(new_note, '')), ''),
      updated_at = now()
  where id = target_user
  returning * into v_result;

  if v_result.id is null then
    raise exception 'User not found.';
  end if;
  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPCs: admin course management
-- ---------------------------------------------------------------------------
create or replace function public.admin_create_course(
  p_code text,
  p_name text,
  p_department text default null,
  p_description text default null,
  p_duration_months integer default null
)
returns public.courses
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_name text := trim(coalesce(p_name, ''));
  v_result public.courses;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only administrators can add courses.';
  end if;
  if v_code = '' or v_name = '' then
    raise exception 'Course code and name are required.';
  end if;
  if exists (select 1 from public.courses where upper(code) = v_code) then
    raise exception 'A course with that code already exists.';
  end if;

  insert into public.courses (code, name, department, description, duration_months, is_active, created_by)
  values (v_code, v_name, nullif(trim(coalesce(p_department, '')), ''), nullif(trim(coalesce(p_description, '')), ''), p_duration_months, true, auth.uid())
  returning * into v_result;

  return v_result;
end;
$$;

create or replace function public.admin_update_course(
  p_id uuid,
  p_code text,
  p_name text,
  p_department text default null,
  p_description text default null,
  p_duration_months integer default null,
  p_is_active boolean default true
)
returns public.courses
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_name text := trim(coalesce(p_name, ''));
  v_result public.courses;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only administrators can manage courses.';
  end if;
  if v_code = '' or v_name = '' then
    raise exception 'Course code and name are required.';
  end if;
  if exists (select 1 from public.courses where upper(code) = v_code and id <> p_id) then
    raise exception 'A course with that code already exists.';
  end if;

  update public.courses
  set code = v_code,
      name = v_name,
      department = nullif(trim(coalesce(p_department, '')), ''),
      description = nullif(trim(coalesce(p_description, '')), ''),
      duration_months = p_duration_months,
      is_active = p_is_active,
      updated_at = now()
  where id = p_id
  returning * into v_result;

  if v_result.id is null then
    raise exception 'Course not found.';
  end if;
  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: admin enrolment verification
-- ---------------------------------------------------------------------------
create or replace function public.admin_review_enrolment(
  p_enrolment_id uuid,
  new_status public.enrolment_status,
  new_comment text default null
)
returns public.enrolments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result public.enrolments;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only administrators can verify enrolments.';
  end if;
  if new_status not in ('Approved', 'Rejected') then
    raise exception 'Verification status must be Approved or Rejected.';
  end if;
  if new_status = 'Rejected' and coalesce(trim(new_comment), '') = '' then
    raise exception 'A reason is required when rejecting an enrolment.';
  end if;

  update public.enrolments
  set status = new_status,
      reviewer_comment = nullif(trim(coalesce(new_comment, '')), ''),
      verified_by = auth.uid(),
      verified_at = now(),
      updated_at = now()
  where id = p_enrolment_id
  returning * into v_result;

  if v_result.id is null then
    raise exception 'Enrolment not found.';
  end if;
  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.courses enable row level security;
alter table public.enrolments enable row level security;

-- Profiles: students must not be able to edit their own approval state or insert profiles.
drop policy if exists "profiles_update_own" on public.profiles;
drop policy if exists "profiles_insert_own" on public.profiles;

-- Courses: everyone authenticated can browse; only admins write.
drop policy if exists "courses_select_all" on public.courses;
create policy "courses_select_all"
on public.courses for select to authenticated
using (true);

drop policy if exists "courses_admin_insert" on public.courses;
create policy "courses_admin_insert"
on public.courses for insert to authenticated
with check (public.is_admin());

drop policy if exists "courses_admin_update" on public.courses;
create policy "courses_admin_update"
on public.courses for update to authenticated
using (public.is_admin())
with check (public.is_admin());

drop policy if exists "courses_admin_delete" on public.courses;
create policy "courses_admin_delete"
on public.courses for delete to authenticated
using (public.is_admin());

-- Enrolments: students see their own; staff see all; only admins verify.
drop policy if exists "enrolments_select_own" on public.enrolments;
create policy "enrolments_select_own"
on public.enrolments for select to authenticated
using (student_id = auth.uid());

drop policy if exists "enrolments_select_staff" on public.enrolments;
create policy "enrolments_select_staff"
on public.enrolments for select to authenticated
using (public.is_supervisor_or_admin());

drop policy if exists "enrolments_insert_student_pending" on public.enrolments;
create policy "enrolments_insert_student_pending"
on public.enrolments for insert to authenticated
with check (
  student_id = auth.uid()
  and public.is_approved_registration()
  and status = 'Pending'
  and verified_by is null
  and verified_at is null
  and reviewer_comment is null
);

drop policy if exists "enrolments_admin_update" on public.enrolments;
create policy "enrolments_admin_update"
on public.enrolments for update to authenticated
using (public.is_admin())
with check (public.is_admin());

drop policy if exists "enrolments_admin_delete" on public.enrolments;
create policy "enrolments_admin_delete"
on public.enrolments for delete to authenticated
using (public.is_admin());

-- Logbook entries: only fully approved students may create/edit entries.
drop policy if exists "logbook_entries_insert_student_own" on public.logbook_entries;
create policy "logbook_entries_insert_student_own"
on public.logbook_entries for insert to authenticated
with check (
  user_id = auth.uid()
  and public.is_approved_student()
  and status = 'Pending'
  and reviewed_by is null
  and reviewed_at is null
  and reviewer_comment is null
);

drop policy if exists "logbook_entries_update_own_pending" on public.logbook_entries;
create policy "logbook_entries_update_own_pending"
on public.logbook_entries for update to authenticated
using (
  user_id = auth.uid()
  and public.is_approved_student()
  and status = 'Pending'
)
with check (
  user_id = auth.uid()
  and public.is_approved_student()
  and status = 'Pending'
  and reviewed_by is null
  and reviewed_at is null
  and reviewer_comment is null
);

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
grant usage on schema public to authenticated;
grant select on public.profiles to authenticated;
grant select on public.courses to authenticated;
grant select, insert on public.enrolments to authenticated;

grant execute on function public.is_approved_registration() to authenticated;
grant execute on function public.is_approved_student() to authenticated;
grant execute on function public.submit_enrolment(uuid) to authenticated;
grant execute on function public.admin_set_account_status(uuid, public.account_status, text) to authenticated;
grant execute on function public.admin_create_course(text, text, text, text, integer) to authenticated;
grant execute on function public.admin_update_course(uuid, text, text, text, text, integer, boolean) to authenticated;
grant execute on function public.admin_review_enrolment(uuid, public.enrolment_status, text) to authenticated;

commit;
