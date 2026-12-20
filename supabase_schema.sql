-- Smart Logbook (Supabase/PostgreSQL) schema
-- Initial actors (roles): student, supervisor, admin
--
-- How it maps to the app:
-- - Students register/sign in, create and view their own logbook entries.
-- - Supervisors review pending logbooks (approve/reject with feedback) and view reports.
-- - Admins can view/manage visibility across users and all logbook entries and can also review.
--
-- Run this file in the Supabase SQL Editor (or via psql) on a new project.
-- IMPORTANT: Run the SQL only (do not include any surrounding chat/text).
-- After this file, run enrolment_schema.sql (courses, enrolments, approval
-- status, admin RPCs), then academic_schema.sql (programmes, years, levels,
-- official student records, verified enrolments and course assignment), then
-- verification_schema.sql (verification status, suspension and audit trail).

begin;

-- ---------------------------------------------------------------------------
-- Extensions
-- ---------------------------------------------------------------------------
create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_type where typname = 'user_role') then
    create type public.user_role as enum ('student', 'supervisor', 'admin');
  end if;

  if not exists (select 1 from pg_type where typname = 'logbook_status') then
    create type public.logbook_status as enum ('Pending', 'Approved', 'Rejected');
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Profiles
-- One row per authenticated user (linked to auth.users).
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  registration_number text,
  email text unique,
  role public.user_role not null default 'student',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_full_name_length check (char_length(trim(full_name)) > 0)
);

comment on table public.profiles is 'Application user profiles for students, supervisors, and admins.';
comment on column public.profiles.id is 'Matches auth.users.id.';
comment on column public.profiles.registration_number is 'Student/staff registration number (optional for non-students).';

-- ---------------------------------------------------------------------------
-- Logbook entries
-- ---------------------------------------------------------------------------
create table if not exists public.logbook_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  entry_date date not null,
  location text,
  activities text not null,
  problem text,
  solution text,
  photo_name text,
  photo_url text,
  cloudinary_public_id text,
  status public.logbook_status not null default 'Pending',
  reviewer_comment text,
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint logbook_entries_activities_length check (char_length(trim(activities)) > 0),
  constraint logbook_entries_reviewed_fields_check check (
    (status = 'Pending' and reviewed_at is null)
    or (status in ('Approved', 'Rejected') and reviewed_at is not null)
  )
);

comment on table public.logbook_entries is 'Daily/periodic practical training logbook entries submitted by students.';
comment on column public.logbook_entries.user_id is 'Student owner (profile id).';
comment on column public.logbook_entries.reviewed_by is 'Supervisor/admin who reviewed the entry.';

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------
create index if not exists profiles_role_idx on public.profiles (role);
create index if not exists profiles_created_at_idx on public.profiles (created_at desc);

create index if not exists logbook_entries_user_id_idx on public.logbook_entries (user_id);
create index if not exists logbook_entries_status_idx on public.logbook_entries (status);
create index if not exists logbook_entries_entry_date_idx on public.logbook_entries (entry_date desc);
create index if not exists logbook_entries_created_at_idx on public.logbook_entries (created_at desc);
create index if not exists logbook_entries_reviewed_by_idx on public.logbook_entries (reviewed_by);
create index if not exists logbook_entries_user_date_idx on public.logbook_entries (user_id, entry_date desc);

-- ---------------------------------------------------------------------------
-- Timestamp maintenance
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_profiles_updated_at on public.profiles;
create trigger set_profiles_updated_at
before update on public.profiles
for each row
execute function public.set_updated_at();

drop trigger if exists set_logbook_entries_updated_at on public.logbook_entries;
create trigger set_logbook_entries_updated_at
before update on public.logbook_entries
for each row
execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Auth -> profile bootstrap
-- Creates a profile row when a new auth user is created.
-- Reads full_name/registration_number from auth user metadata (signUp options.data).
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  meta_full_name text;
  meta_reg_no text;
begin
  meta_full_name := nullif(trim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), '');
  meta_reg_no := nullif(trim(coalesce(new.raw_user_meta_data ->> 'registration_number', '')), '');

  insert into public.profiles (id, full_name, registration_number, email, role)
  values (
    new.id,
    coalesce(meta_full_name, split_part(coalesce(new.email, 'User'), '@', 1), 'User'),
    meta_reg_no,
    new.email,
    'student'
  )
  on conflict (id) do update
    set full_name = excluded.full_name,
        registration_number = coalesce(excluded.registration_number, public.profiles.registration_number),
        email = excluded.email,
        updated_at = now();

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row
execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Helper functions for RLS (SECURITY DEFINER to avoid recursive policy lookups)
-- ---------------------------------------------------------------------------
create or replace function public.current_user_role()
returns public.user_role
language sql
stable
security definer
set search_path = public
as $$
  select p.role
  from public.profiles p
  where p.id = auth.uid()
  limit 1;
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin'
  );
$$;

create or replace function public.is_supervisor_or_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role in ('supervisor', 'admin')
  );
$$;

-- ---------------------------------------------------------------------------
-- Review RPC (used by the app: rpc('review_logbook', { entry_id, new_status, new_comment }))
-- ---------------------------------------------------------------------------
create or replace function public.review_logbook(
  entry_id uuid,
  new_status public.logbook_status,
  new_comment text default null
)
returns public.logbook_entries
language plpgsql
security definer
set search_path = public
as $$
declare
  reviewer uuid;
  updated_row public.logbook_entries;
begin
  reviewer := auth.uid();

  if reviewer is null then
    raise exception 'Authentication required.';
  end if;

  if not public.is_supervisor_or_admin() then
    raise exception 'Only supervisors or admins can review logbooks.';
  end if;

  if new_status not in ('Approved', 'Rejected') then
    raise exception 'Review status must be Approved or Rejected.';
  end if;

  if new_status = 'Rejected' and coalesce(trim(new_comment), '') = '' then
    raise exception 'A comment is required when rejecting a logbook.';
  end if;

  update public.logbook_entries
  set status = new_status,
      reviewer_comment = nullif(trim(coalesce(new_comment, '')), ''),
      reviewed_by = reviewer,
      reviewed_at = now(),
      updated_at = now()
  where id = entry_id
  returning * into updated_row;

  if updated_row.id is null then
    raise exception 'Logbook entry not found.';
  end if;

  return updated_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.logbook_entries enable row level security;

-- Profiles policies
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
on public.profiles
for select
to authenticated
using (id = auth.uid());

drop policy if exists "profiles_select_staff" on public.profiles;
create policy "profiles_select_staff"
on public.profiles
for select
to authenticated
using (public.is_supervisor_or_admin());

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
on public.profiles
for insert
to authenticated
with check (id = auth.uid());

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
on public.profiles
for update
to authenticated
using (id = auth.uid())
with check (id = auth.uid() and role = public.current_user_role());

drop policy if exists "profiles_admin_update" on public.profiles;
create policy "profiles_admin_update"
on public.profiles
for update
to authenticated
using (public.is_admin())
with check (public.is_admin());

-- Logbook entries policies
drop policy if exists "logbook_entries_select_own" on public.logbook_entries;
create policy "logbook_entries_select_own"
on public.logbook_entries
for select
to authenticated
using (user_id = auth.uid());

drop policy if exists "logbook_entries_select_staff" on public.logbook_entries;
create policy "logbook_entries_select_staff"
on public.logbook_entries
for select
to authenticated
using (public.is_supervisor_or_admin());

drop policy if exists "logbook_entries_insert_student_own" on public.logbook_entries;
create policy "logbook_entries_insert_student_own"
on public.logbook_entries
for insert
to authenticated
with check (
  user_id = auth.uid()
  and public.current_user_role() = 'student'
  and status = 'Pending'
  and reviewed_by is null
  and reviewed_at is null
  and reviewer_comment is null
);

drop policy if exists "logbook_entries_update_own_pending" on public.logbook_entries;
create policy "logbook_entries_update_own_pending"
on public.logbook_entries
for update
to authenticated
using (
  user_id = auth.uid()
  and public.current_user_role() = 'student'
  and status = 'Pending'
)
with check (
  user_id = auth.uid()
  and public.current_user_role() = 'student'
  and status = 'Pending'
  and reviewed_by is null
  and reviewed_at is null
  and reviewer_comment is null
);

drop policy if exists "logbook_entries_delete_own_pending" on public.logbook_entries;
create policy "logbook_entries_delete_own_pending"
on public.logbook_entries
for delete
to authenticated
using (
  user_id = auth.uid()
  and public.current_user_role() = 'student'
  and status = 'Pending'
);

drop policy if exists "logbook_entries_admin_delete" on public.logbook_entries;
create policy "logbook_entries_admin_delete"
on public.logbook_entries
for delete
to authenticated
using (public.is_admin());

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
grant usage on schema public to anon, authenticated;

grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.logbook_entries to authenticated;

grant execute on function public.current_user_role() to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_supervisor_or_admin() to authenticated;
grant execute on function public.review_logbook(uuid, public.logbook_status, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Post-setup notes (run manually as needed)
-- ---------------------------------------------------------------------------
-- 1) Create users in Supabase Auth (Dashboard > Authentication), then promote roles:
--    update public.profiles set role = 'admin' where email = 'admin@example.com';
--    update public.profiles set role = 'supervisor' where email = 'supervisor@example.com';
--
-- 2) The app currently uses Cloudinary unsigned uploads (cloudinary.js).
--    If you prefer Supabase Storage for photos, add a storage bucket + storage policies
--    and update the frontend upload logic accordingly.

commit;
