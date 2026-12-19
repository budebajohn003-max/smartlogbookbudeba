-- Smart Logbook — Academic Management & Student Enrolment Module
--
-- Run AFTER supabase_schema.sql and enrolment_schema.sql in the Supabase SQL Editor.
-- Additive and idempotent. It never drops existing tables or data.
--
-- Adds: academic_programmes, academic_years, academic_levels, programme_courses,
--       student_records, student_enrolments, enrolment_courses,
--       profile verification audit fields, logbook enrolment/course links,
--       RLS policies, RPCs, and a guarded one-time backfill from legacy enrolments.

begin;

-- ---------------------------------------------------------------------------
-- Academic reference tables
-- ---------------------------------------------------------------------------
create table if not exists public.academic_programmes (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  name text not null,
  department text,
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint academic_programmes_code_key unique (code),
  constraint academic_programmes_name_key unique (name),
  constraint academic_programmes_code_check check (char_length(trim(code)) > 0),
  constraint academic_programmes_name_check check (char_length(trim(name)) > 0)
);

create table if not exists public.academic_years (
  id uuid primary key default gen_random_uuid(),
  label text not null,
  start_date date,
  end_date date,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint academic_years_label_key unique (label),
  constraint academic_years_label_check check (char_length(trim(label)) > 0)
);

create table if not exists public.academic_levels (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  name text not null,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint academic_levels_code_key unique (code),
  constraint academic_levels_name_check check (char_length(trim(name)) > 0)
);

create table if not exists public.programme_courses (
  programme_id uuid not null references public.academic_programmes(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  is_core boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (programme_id, course_id)
);

comment on table public.programme_courses is 'Courses officially offered by an academic programme.';

-- ---------------------------------------------------------------------------
-- Official student roster
-- ---------------------------------------------------------------------------
create table if not exists public.student_records (
  id uuid primary key default gen_random_uuid(),
  registration_number text not null,
  full_name text not null,
  programme_id uuid references public.academic_programmes(id) on delete set null,
  intake_year text,
  email text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint student_records_regno_key unique (registration_number),
  constraint student_records_regno_check check (char_length(trim(registration_number)) > 0),
  constraint student_records_name_check check (char_length(trim(full_name)) > 0)
);

comment on table public.student_records is 'Admin-managed official student records used to validate registration numbers at signup.';

-- ---------------------------------------------------------------------------
-- Student enrolments (header) + assigned courses
-- ---------------------------------------------------------------------------
create table if not exists public.student_enrolments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  programme_id uuid not null references public.academic_programmes(id) on delete restrict,
  academic_year_id uuid not null references public.academic_years(id) on delete restrict,
  level_id uuid not null references public.academic_levels(id) on delete restrict,
  status public.enrolment_status not null default 'Pending',
  reviewer_comment text,
  verified_by uuid references public.profiles(id) on delete set null,
  verified_at timestamptz,
  is_current boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint student_enrolments_unique_key unique (student_id, academic_year_id, programme_id),
  constraint student_enrolments_review_check check (
    (status = 'Pending' and verified_at is null and reviewer_comment is null)
    or (status in ('Approved', 'Rejected') and verified_at is not null)
  )
);

create unique index if not exists student_enrolments_one_current
  on public.student_enrolments (student_id) where is_current = true;

create table if not exists public.enrolment_courses (
  enrolment_id uuid not null references public.student_enrolments(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  assigned_by uuid references public.profiles(id) on delete set null,
  assigned_at timestamptz not null default now(),
  primary key (enrolment_id, course_id)
);

comment on table public.student_enrolments is 'Student academic enrolment per programme, year and level. Supports history.';
comment on table public.enrolment_courses is 'Courses officially assigned to an approved student enrolment.';

-- ---------------------------------------------------------------------------
-- Extend existing tables (non-breaking)
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists verification_requested_at timestamptz,
  add column if not exists verified_by uuid references public.profiles(id) on delete set null,
  add column if not exists verified_at timestamptz,
  add column if not exists verification_note text;

alter table public.logbook_entries
  add column if not exists enrolment_id uuid references public.student_enrolments(id) on delete set null,
  add column if not exists course_id uuid references public.courses(id) on delete set null;

comment on column public.profiles.verified_at is 'When an admin verified the student registration.';
comment on column public.logbook_entries.enrolment_id is 'Academic enrolment active when this logbook entry was created.';

create index if not exists academic_programmes_active_idx on public.academic_programmes (is_active, code);
create index if not exists academic_years_active_idx on public.academic_years (is_active, label);
create index if not exists academic_levels_order_idx on public.academic_levels (sort_order, code);
create index if not exists programme_courses_programme_idx on public.programme_courses (programme_id);
create index if not exists student_records_regno_idx on public.student_records (registration_number);
create index if not exists student_records_programme_idx on public.student_records (programme_id);
create index if not exists student_enrolments_student_idx on public.student_enrolments (student_id, created_at desc);
create index if not exists student_enrolments_status_idx on public.student_enrolments (status);
create index if not exists student_enrolments_current_idx on public.student_enrolments (student_id) where is_current = true;
create index if not exists enrolment_courses_enrolment_idx on public.enrolment_courses (enrolment_id);
create index if not exists logbook_entries_enrolment_idx on public.logbook_entries (enrolment_id);
create index if not exists logbook_entries_course_idx on public.logbook_entries (course_id);

-- ---------------------------------------------------------------------------
-- Timestamp maintenance
-- ---------------------------------------------------------------------------
drop trigger if exists set_academic_programmes_updated_at on public.academic_programmes;
create trigger set_academic_programmes_updated_at before update on public.academic_programmes
for each row execute function public.set_updated_at();

drop trigger if exists set_academic_years_updated_at on public.academic_years;
create trigger set_academic_years_updated_at before update on public.academic_years
for each row execute function public.set_updated_at();

drop trigger if exists set_academic_levels_updated_at on public.academic_levels;
create trigger set_academic_levels_updated_at before update on public.academic_levels
for each row execute function public.set_updated_at();

drop trigger if exists set_student_records_updated_at on public.student_records;
create trigger set_student_records_updated_at before update on public.student_records
for each row execute function public.set_updated_at();

drop trigger if exists set_student_enrolments_updated_at on public.student_enrolments;
create trigger set_student_enrolments_updated_at before update on public.student_enrolments
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.owns_student_record(p_regno text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and upper(btrim(coalesce(p.registration_number, ''))) = upper(btrim(coalesce(p_regno, '@@none@@')))
  );
$$;

create or replace function public.can_submit_logbook()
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
      and (
        exists (
          select 1 from public.student_enrolments se
          where se.student_id = p.id and se.status = 'Approved' and se.is_current = true
        )
        or exists (
          select 1 from public.enrolments e
          where e.student_id = p.id and e.status = 'Approved'
        )
      )
  );
$$;

-- ---------------------------------------------------------------------------
-- RPC: official-record check at registration (safe for anonymous callers)
-- ---------------------------------------------------------------------------
create or replace function public.lookup_student_record(
  p_regno text,
  p_full_name text
)
returns table (found boolean, registration_number text, full_name text, programme_name text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_regno text := upper(btrim(coalesce(p_regno, '')));
  v_name text := regexp_replace(lower(btrim(coalesce(p_full_name, ''))), '\s+', ' ', 'g');
  v_found boolean := false;
  v_out_regno text;
  v_out_name text;
  v_out_programme text;
begin
  select true, sr.registration_number, sr.full_name, ap.name
    into v_found, v_out_regno, v_out_name, v_out_programme
  from public.student_records sr
  left join public.academic_programmes ap on ap.id = sr.programme_id
  where upper(btrim(sr.registration_number)) = v_regno
    and regexp_replace(lower(btrim(sr.full_name)), '\s+', ' ', 'g') = v_name
    and sr.is_active = true
  limit 1;

  return query select coalesce(v_found, false), v_out_regno, v_out_name, v_out_programme;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: admin verification (extends existing signature)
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
  v_note text := nullif(trim(coalesce(new_note, '')), '');
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only administrators can verify student accounts.';
  end if;
  if target_user = auth.uid() then
    raise exception 'You cannot change your own verification status.';
  end if;
  if new_status not in ('Pending', 'Approved', 'Rejected') then
    raise exception 'Invalid verification status.';
  end if;

  if new_status in ('Approved', 'Rejected') then
    update public.profiles
    set account_status = new_status,
        account_status_note = v_note,
        verification_note = v_note,
        verified_by = auth.uid(),
        verified_at = now(),
        updated_at = now()
    where id = target_user
    returning * into v_result;
  else
    update public.profiles
    set account_status = new_status,
        account_status_note = v_note,
        verification_note = null,
        verified_by = null,
        verified_at = null,
        updated_at = now()
    where id = target_user
    returning * into v_result;
  end if;

  if v_result.id is null then
    raise exception 'User not found.';
  end if;
  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPCs: enrolment management
-- ---------------------------------------------------------------------------
create or replace function public.create_student_enrolment(
  p_student_id uuid,
  p_programme_id uuid,
  p_academic_year_id uuid,
  p_level_id uuid
)
returns public.student_enrolments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result public.student_enrolments;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only administrators can create enrolments.';
  end if;

  insert into public.student_enrolments (student_id, programme_id, academic_year_id, level_id, status)
  values (p_student_id, p_programme_id, p_academic_year_id, p_level_id, 'Pending')
  returning * into v_result;

  return v_result;
end;
$$;

create or replace function public.admin_set_enrolment_status(
  p_enrolment_id uuid,
  new_status public.enrolment_status,
  new_comment text default null
)
returns public.student_enrolments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result public.student_enrolments;
  v_student uuid;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only administrators can review enrolments.';
  end if;
  if new_status not in ('Approved', 'Rejected') then
    raise exception 'Enrolment status must be Approved or Rejected.';
  end if;
  if new_status = 'Rejected' and coalesce(trim(new_comment), '') = '' then
    raise exception 'A reason is required when rejecting an enrolment.';
  end if;

  select student_id into v_student from public.student_enrolments where id = p_enrolment_id;
  if v_student is null then
    raise exception 'Enrolment not found.';
  end if;

  if new_status = 'Approved' then
    update public.student_enrolments set is_current = false
    where student_id = v_student and id <> p_enrolment_id;
  end if;

  update public.student_enrolments
  set status = new_status,
      reviewer_comment = nullif(trim(coalesce(new_comment, '')), ''),
      verified_by = auth.uid(),
      verified_at = now(),
      is_current = (new_status = 'Approved'),
      updated_at = now()
  where id = p_enrolment_id
  returning * into v_result;

  return v_result;
end;
$$;

create or replace function public.admin_assign_course_to_enrolment(
  p_enrolment_id uuid,
  p_course_id uuid
)
returns public.enrolment_courses
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status public.enrolment_status;
  v_active boolean;
  v_result public.enrolment_courses;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only administrators can assign courses.';
  end if;

  select status into v_status from public.student_enrolments where id = p_enrolment_id;
  if v_status is null then
    raise exception 'Enrolment not found.';
  end if;
  if v_status <> 'Approved' then
    raise exception 'Courses can only be assigned to an approved enrolment.';
  end if;

  select is_active into v_active from public.courses where id = p_course_id;
  if v_active is null then
    raise exception 'Course not found.';
  end if;
  if not v_active then
    raise exception 'Cannot assign an inactive course.';
  end if;

  insert into public.enrolment_courses (enrolment_id, course_id, assigned_by)
  values (p_enrolment_id, p_course_id, auth.uid())
  on conflict (enrolment_id, course_id)
  do update set assigned_by = excluded.assigned_by, assigned_at = now()
  returning * into v_result;

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.academic_programmes enable row level security;
alter table public.academic_years enable row level security;
alter table public.academic_levels enable row level security;
alter table public.programme_courses enable row level security;
alter table public.student_records enable row level security;
alter table public.student_enrolments enable row level security;
alter table public.enrolment_courses enable row level security;

-- Reference tables: everyone authenticated reads; only admins write.
drop policy if exists "academic_programmes_select" on public.academic_programmes;
create policy "academic_programmes_select" on public.academic_programmes
for select to authenticated using (true);
drop policy if exists "academic_programmes_admin_write" on public.academic_programmes;
create policy "academic_programmes_admin_write" on public.academic_programmes
for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "academic_years_select" on public.academic_years;
create policy "academic_years_select" on public.academic_years
for select to authenticated using (true);
drop policy if exists "academic_years_admin_write" on public.academic_years;
create policy "academic_years_admin_write" on public.academic_years
for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "academic_levels_select" on public.academic_levels;
create policy "academic_levels_select" on public.academic_levels
for select to authenticated using (true);
drop policy if exists "academic_levels_admin_write" on public.academic_levels;
create policy "academic_levels_admin_write" on public.academic_levels
for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "programme_courses_select" on public.programme_courses;
create policy "programme_courses_select" on public.programme_courses
for select to authenticated using (true);
drop policy if exists "programme_courses_admin_write" on public.programme_courses;
create policy "programme_courses_admin_write" on public.programme_courses
for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Official student records: admin full access, student may read only their own row.
drop policy if exists "student_records_admin_all" on public.student_records;
create policy "student_records_admin_all" on public.student_records
for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "student_records_select_own" on public.student_records;
create policy "student_records_select_own" on public.student_records
for select to authenticated using (public.owns_student_record(registration_number));

-- Student enrolments: student reads own; admin writes all.
drop policy if exists "student_enrolments_select_own" on public.student_enrolments;
create policy "student_enrolments_select_own" on public.student_enrolments
for select to authenticated using (student_id = auth.uid());
drop policy if exists "student_enrolments_select_staff" on public.student_enrolments;
create policy "student_enrolments_select_staff" on public.student_enrolments
for select to authenticated using (public.is_supervisor_or_admin());
drop policy if exists "student_enrolments_admin_write" on public.student_enrolments;
create policy "student_enrolments_admin_write" on public.student_enrolments
for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Assigned courses: student reads only through own enrolment; admin writes all.
drop policy if exists "enrolment_courses_select_own" on public.enrolment_courses;
create policy "enrolment_courses_select_own" on public.enrolment_courses
for select to authenticated using (
  exists (select 1 from public.student_enrolments se where se.id = enrolment_id and se.student_id = auth.uid())
);
drop policy if exists "enrolment_courses_select_staff" on public.enrolment_courses;
create policy "enrolment_courses_select_staff" on public.enrolment_courses
for select to authenticated using (public.is_supervisor_or_admin());
drop policy if exists "enrolment_courses_admin_write" on public.enrolment_courses;
create policy "enrolment_courses_admin_write" on public.enrolment_courses
for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Logbook writes now accept verified + current academic enrolment (or legacy enrolment).
drop policy if exists "logbook_entries_insert_student_own" on public.logbook_entries;
create policy "logbook_entries_insert_student_own" on public.logbook_entries
for insert to authenticated
with check (
  user_id = auth.uid()
  and public.can_submit_logbook()
  and status = 'Pending'
  and reviewed_by is null
  and reviewed_at is null
  and reviewer_comment is null
);

drop policy if exists "logbook_entries_update_own_pending" on public.logbook_entries;
create policy "logbook_entries_update_own_pending" on public.logbook_entries
for update to authenticated
using (user_id = auth.uid() and public.can_submit_logbook() and status = 'Pending')
with check (
  user_id = auth.uid()
  and public.can_submit_logbook()
  and status = 'Pending'
  and reviewed_by is null
  and reviewed_at is null
  and reviewer_comment is null
);

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
grant select, insert, update, delete on
  public.academic_programmes,
  public.academic_years,
  public.academic_levels,
  public.programme_courses,
  public.student_records,
  public.student_enrolments,
  public.enrolment_courses
to authenticated;

grant execute on function public.owns_student_record(text) to authenticated;
grant execute on function public.can_submit_logbook() to authenticated;
grant execute on function public.lookup_student_record(text, text) to anon, authenticated;
grant execute on function public.admin_set_account_status(uuid, public.account_status, text) to authenticated;
grant execute on function public.create_student_enrolment(uuid, uuid, uuid, uuid) to authenticated;
grant execute on function public.admin_set_enrolment_status(uuid, public.enrolment_status, text) to authenticated;
grant execute on function public.admin_assign_course_to_enrolment(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- One-time backfill from the existing legacy course-enrolment module
-- ---------------------------------------------------------------------------
do $$
declare
  v_programme uuid;
  v_year uuid;
  v_level uuid;
  v_year_label text := to_char(now(), 'YYYY') || '/' || to_char(now() + interval '1 year', 'YYYY');
begin
  if exists (select 1 from public.app_meta where key = 'academic_schema_backfill_done') then
    return;
  end if;
  insert into public.app_meta (key, value) values ('academic_schema_backfill_done', now()::text);

  insert into public.academic_programmes (code, name, department, description)
  values ('GENERAL', 'General Programme', null, 'Default programme for accounts created before academic management was introduced.')
  on conflict (code) do nothing;
  select id into v_programme from public.academic_programmes where code = 'GENERAL';

  insert into public.academic_years (label, start_date, end_date)
  values (v_year_label, date_trunc('year', now())::date, (date_trunc('year', now()) + interval '1 year - 1 day')::date)
  on conflict (label) do nothing;
  select id into v_year from public.academic_years where label = v_year_label;

  insert into public.academic_levels (code, name, sort_order)
  values ('L100', 'Level 100', 1), ('L200', 'Level 200', 2), ('L300', 'Level 300', 3), ('L400', 'Level 400', 4)
  on conflict (code) do nothing;
  select id into v_level from public.academic_levels where code = 'L100';

  insert into public.student_records (registration_number, full_name, programme_id, email)
  select p.registration_number, p.full_name, v_programme, p.email
  from public.profiles p
  where p.role = 'student'
    and nullif(btrim(coalesce(p.registration_number, '')), '') is not null
  on conflict (registration_number) do nothing;

  insert into public.student_enrolments (
    student_id, programme_id, academic_year_id, level_id, status, reviewer_comment,
    verified_by, verified_at, is_current
  )
  select
    e.student_id, v_programme, v_year, v_level, 'Approved', e.reviewer_comment,
    e.verified_by, coalesce(e.verified_at, now()), true
  from public.enrolments e
  where e.status = 'Approved'
  on conflict (student_id, academic_year_id, programme_id) do nothing;

  insert into public.enrolment_courses (enrolment_id, course_id, assigned_at)
  select se.id, e.course_id, coalesce(e.verified_at, now())
  from public.enrolments e
  join public.student_enrolments se
    on se.student_id = e.student_id and se.is_current = true
  where e.status = 'Approved'
  on conflict (enrolment_id, course_id) do nothing;

  update public.logbook_entries le
  set enrolment_id = se.id,
      course_id = ec.course_id
  from public.student_enrolments se
  left join public.enrolment_courses ec on ec.enrolment_id = se.id
  where se.student_id = le.user_id and se.is_current = true
    and le.enrolment_id is null;

  update public.profiles
  set verification_requested_at = coalesce(verification_requested_at, created_at),
      verified_at = coalesce(verified_at, updated_at),
      verification_note = coalesce(verification_note, account_status_note)
  where role = 'student' and account_status = 'Approved';
end
$$;

commit;
