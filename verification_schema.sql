-- Smart Logbook — Student Verification & Approval Management
--
-- Run AFTER supabase_schema.sql, enrolment_schema.sql and academic_schema.sql.
-- Additive and idempotent. No student records or logbook entries are deleted.
--
-- Adds:
--  - Suspended to account_status
--  - verification_status (separate from account_status and enrolment status)
--  - verified academic placement on profiles
--  - verification_actions audit table (admin id, action, reason, date)
--  - admin RPCs for Verify / Approve / Reject / Suspend / Reactivate
--  - RLS-backed access checks requiring Verified + Approved

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
alter type public.account_status add value if not exists 'Suspended';

do $$
begin
  if not exists (select 1 from pg_type where typname = 'verification_status') then
    create type public.verification_status as enum ('Pending', 'Verified', 'Rejected');
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Profiles: separate verification state and verified academic placement
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists verification_status public.verification_status not null default 'Pending',
  add column if not exists verification_reason text,
  add column if not exists verified_programme_id uuid references public.academic_programmes(id) on delete set null,
  add column if not exists verified_academic_year_id uuid references public.academic_years(id) on delete set null,
  add column if not exists verified_level_id uuid references public.academic_levels(id) on delete set null;

comment on column public.profiles.verification_status is 'Result of admin verification against official student records. Separate from account_status.';
comment on column public.profiles.verification_reason is 'Reason a verification request was rejected.';
comment on column public.profiles.verified_programme_id is 'Programme confirmed by the administrator during verification.';

create index if not exists profiles_verification_status_idx on public.profiles (verification_status);

-- ---------------------------------------------------------------------------
-- Audit log of administrative decisions
-- ---------------------------------------------------------------------------
create table if not exists public.verification_actions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  admin_id uuid references public.profiles(id) on delete set null,
  action text not null,
  reason text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint verification_actions_action_check check (
    action in ('ViewDetails', 'ViewHistory', 'Verify', 'Approve', 'Reject', 'Suspend', 'Reactivate', 'ResetVerification')
  )
);

comment on table public.verification_actions is 'Audit trail of admin verification and account decisions.';

create index if not exists verification_actions_student_idx on public.verification_actions (student_id, created_at desc);
create index if not exists verification_actions_admin_idx on public.verification_actions (admin_id, created_at desc);
create index if not exists verification_actions_action_idx on public.verification_actions (action);

-- ---------------------------------------------------------------------------
-- Access helpers: verified AND approved are both required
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
      and p.verification_status = 'Verified'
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
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.role = 'student'
      and p.account_status = 'Approved'
      and p.verification_status = 'Verified'
      and (
        exists (
          select 1 from public.enrolments e
          where e.student_id = p.id and e.status = 'Approved'
        )
        or exists (
          select 1 from public.student_enrolments se
          where se.student_id = p.id and se.status = 'Approved' and se.is_current = true
        )
      )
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
      and p.verification_status = 'Verified'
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
-- Internal audit helper
-- ---------------------------------------------------------------------------
create or replace function public.log_verification_action(
  p_student_id uuid,
  p_action text,
  p_reason text default null,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only administrators can record verification actions.';
  end if;
  insert into public.verification_actions (student_id, admin_id, action, reason, metadata)
  values (p_student_id, auth.uid(), p_action, nullif(trim(coalesce(p_reason, '')), ''), coalesce(p_metadata, '{}'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------
-- Verify against official student records
-- ---------------------------------------------------------------------------
create or replace function public.admin_verify_student(
  p_student_id uuid,
  p_programme_id uuid default null,
  p_academic_year_id uuid default null,
  p_level_id uuid default null,
  p_reason text default null
)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result public.profiles;
  v_record public.student_records;
  v_programme uuid;
  v_year uuid;
  v_level uuid;
  v_meta jsonb;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only administrators can verify students.';
  end if;

  select * into v_result from public.profiles where id = p_student_id;
  if v_result.id is null then
    raise exception 'Student account not found.';
  end if;
  if v_result.role <> 'student' then
    raise exception 'Only student accounts can be verified.';
  end if;

  select sr.* into v_record
  from public.student_records sr
  where upper(btrim(sr.registration_number)) = upper(btrim(coalesce(v_result.registration_number, '')))
    and regexp_replace(lower(btrim(sr.full_name)), '\s+', ' ', 'g')
        = regexp_replace(lower(btrim(coalesce(v_result.full_name, ''))), '\s+', ' ', 'g')
    and sr.is_active = true
  limit 1;

  if v_record.id is null then
    raise exception 'The registration number and full name do not match any official student record.';
  end if;

  v_programme := coalesce(p_programme_id, v_record.programme_id);
  v_year := coalesce(
    p_academic_year_id,
    (select id from public.academic_years where is_active = true order by label desc limit 1)
  );
  v_level := coalesce(
    p_level_id,
    (select id from public.academic_levels where is_active = true order by sort_order limit 1)
  );

  update public.profiles
  set verification_status = 'Verified',
      verification_reason = null,
      verification_note = nullif(trim(coalesce(p_reason, '')), ''),
      verified_by = auth.uid(),
      verified_at = now(),
      verification_requested_at = coalesce(verification_requested_at, created_at),
      verified_programme_id = v_programme,
      verified_academic_year_id = v_year,
      verified_level_id = v_level,
      updated_at = now()
  where id = p_student_id
  returning * into v_result;

  v_meta := jsonb_build_object(
    'matched_registration_number', v_record.registration_number,
    'matched_full_name', v_record.full_name,
    'programme_id', v_programme,
    'academic_year_id', v_year,
    'level_id', v_level
  );
  perform public.log_verification_action(p_student_id, 'Verify', p_reason, v_meta);

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reject verification or reset it to pending
-- ---------------------------------------------------------------------------
create or replace function public.admin_set_verification_status(
  p_student_id uuid,
  p_status public.verification_status,
  p_reason text default null
)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result public.profiles;
  v_note text := nullif(trim(coalesce(p_reason, '')), '');
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only administrators can review verification requests.';
  end if;
  if p_status not in ('Rejected', 'Pending') then
    raise exception 'Use admin_verify_student() to mark a student as Verified.';
  end if;
  if p_status = 'Rejected' and v_note is null then
    raise exception 'A reason is required when rejecting verification.';
  end if;

  update public.profiles
  set verification_status = p_status,
      verification_reason = case when p_status = 'Rejected' then v_note else null end,
      verification_note = case when p_status = 'Rejected' then v_note else null end,
      verified_by = case when p_status = 'Rejected' then auth.uid() else null end,
      verified_at = case when p_status = 'Rejected' then now() else null end,
      updated_at = now()
  where id = p_student_id
  returning * into v_result;

  if v_result.id is null then
    raise exception 'Student account not found.';
  end if;

  perform public.log_verification_action(
    p_student_id,
    case when p_status = 'Rejected' then 'Reject' else 'ResetVerification' end,
    p_reason
  );
  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Account decisions: Approve / Reject / Suspend / Reactivate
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
  v_action text;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only administrators can change student account status.';
  end if;
  if target_user = auth.uid() then
    raise exception 'You cannot change your own account status.';
  end if;
  if new_status::text not in ('Pending', 'Approved', 'Rejected', 'Suspended') then
    raise exception 'Invalid account status.';
  end if;

  select * into v_result from public.profiles where id = target_user;
  if v_result.id is null then
    raise exception 'User not found.';
  end if;
  if v_result.role <> 'student' then
    raise exception 'Only student accounts use this approval workflow.';
  end if;
  if new_status = 'Approved' and v_result.verification_status <> 'Verified' then
    raise exception 'Verify the student against official records before approving the account.';
  end if;

  v_action := case new_status::text
    when 'Approved' then 'Approve'
    when 'Rejected' then 'Reject'
    when 'Suspended' then 'Suspend'
    else 'ResetVerification'
  end;

  update public.profiles
  set account_status = new_status,
      account_status_note = v_note,
      updated_at = now()
  where id = target_user
  returning * into v_result;

  perform public.log_verification_action(target_user, v_action, new_note);
  return v_result;
end;
$$;

create or replace function public.admin_reactivate_student(
  p_student_id uuid,
  p_reason text default null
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
    raise exception 'Only administrators can reactivate student accounts.';
  end if;

  update public.profiles
  set account_status = 'Approved',
      account_status_note = nullif(trim(coalesce(p_reason, '')), ''),
      updated_at = now()
  where id = p_student_id
    and role = 'student'
    and account_status in ('Suspended', 'Rejected')
  returning * into v_result;

  if v_result.id is null then
    raise exception 'Student account is not suspended or rejected.';
  end if;

  perform public.log_verification_action(p_student_id, 'Reactivate', p_reason);
  return v_result;
end;
$$;

create or replace function public.admin_log_verification_view(
  p_student_id uuid,
  p_action text default 'ViewDetails'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only administrators can view verification records.';
  end if;
  if p_action not in ('ViewDetails', 'ViewHistory') then
    raise exception 'Invalid view action.';
  end if;
  perform public.log_verification_action(p_student_id, p_action, null);
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS: students read only their own audit trail; admins manage everything
-- ---------------------------------------------------------------------------
alter table public.verification_actions enable row level security;

drop policy if exists "verification_actions_admin_all" on public.verification_actions;
create policy "verification_actions_admin_all" on public.verification_actions
for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "verification_actions_select_own" on public.verification_actions;
create policy "verification_actions_select_own" on public.verification_actions
for select to authenticated using (student_id = auth.uid());

grant select, insert on public.verification_actions to authenticated;

grant execute on function public.is_approved_registration() to authenticated;
grant execute on function public.is_approved_student() to authenticated;
grant execute on function public.can_submit_logbook() to authenticated;
grant execute on function public.log_verification_action(uuid, text, text, jsonb) to authenticated;
grant execute on function public.admin_verify_student(uuid, uuid, uuid, uuid, text) to authenticated;
grant execute on function public.admin_set_verification_status(uuid, public.verification_status, text) to authenticated;
grant execute on function public.admin_set_account_status(uuid, public.account_status, text) to authenticated;
grant execute on function public.admin_reactivate_student(uuid, text) to authenticated;
grant execute on function public.admin_log_verification_view(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- One-time backfill: do not lock out accounts created before this migration
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from public.app_meta where key = 'verification_schema_backfill_done') then
    return;
  end if;
  insert into public.app_meta (key, value) values ('verification_schema_backfill_done', now()::text);

  update public.profiles
  set verification_status = case
        when account_status = 'Approved' then 'Verified'
        when account_status = 'Rejected' then 'Rejected'
        else 'Pending'
      end,
      verification_requested_at = coalesce(verification_requested_at, created_at),
      verification_note = coalesce(verification_note, account_status_note)
  where role = 'student';

  update public.profiles p
  set verified_programme_id = se.programme_id,
      verified_academic_year_id = se.academic_year_id,
      verified_level_id = se.level_id
  from public.student_enrolments se
  where se.id = (
    select s2.id from public.student_enrolments s2
    where s2.student_id = p.id
    order by s2.is_current desc, s2.created_at desc
    limit 1
  );

  update public.profiles p
  set verified_programme_id = sr.programme_id
  from public.student_records sr
  where p.verified_programme_id is null
    and upper(btrim(coalesce(p.registration_number, ''))) = upper(btrim(sr.registration_number));
end
$$;

