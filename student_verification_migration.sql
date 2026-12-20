-- Student Verification & Approval Management - additive migration
-- Run AFTER supabase_schema.sql, enrolment_schema.sql, academic_schema.sql, verification_schema.sql.
-- Safe to re-run (idempotent). Does NOT delete student/logbook/enrolment data.
--
-- What this migration adds/fixes:
--  1) Explicit suspension fields on profiles (reason/date/by admin)
--  2) previous_status/new_status on verification_actions audit table
--  3) notifications table for in-app student notifications
--  4) RPC updates to record audit previous/new status + suspension fields + notifications
--  5) Access helpers accept Active/Approved account status naming
--
-- Status model (kept separate):
--  - Account status (profiles.account_status): Pending | Approved | Rejected | Suspended
--      * "Approved" means active/approved account (UI may label Active).
--  - Verification status (profiles.verification_status): Pending | Verified | Rejected
--      * "Verified" means verification approved (UI labels Approved/Verified).
--  - Enrolment status: Pending | Approved | Rejected (unchanged)

begin;

-- ---------------------------------------------------------------------------
-- Profiles: explicit suspension audit fields
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists suspended_reason text,
  add column if not exists suspended_at timestamptz,
  add column if not exists suspended_by uuid references public.profiles(id) on delete set null;

comment on column public.profiles.suspended_reason is 'Reason the account was suspended by an administrator.';
comment on column public.profiles.suspended_at is 'When the account was suspended.';
comment on column public.profiles.suspended_by is 'Administrator who suspended the account.';

-- ---------------------------------------------------------------------------
-- Audit table: previous/new status (required by admin audit history)
-- ---------------------------------------------------------------------------
alter table public.verification_actions
  add column if not exists previous_status text,
  add column if not exists new_status text;

comment on column public.verification_actions.previous_status is 'Status before the administrative action.';
comment on column public.verification_actions.new_status is 'Status after the administrative action.';

-- ---------------------------------------------------------------------------
-- Notifications (in-app student dashboard notifications)
-- ---------------------------------------------------------------------------
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  message text not null,
  type text not null default 'info',
  is_read boolean not null default false,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint notifications_type_check check (type in ('info', 'success', 'warning', 'error', 'verification', 'account'))
);

create index if not exists notifications_user_created_idx on public.notifications (user_id, created_at desc);
create index if not exists notifications_user_unread_idx on public.notifications (user_id, is_read) where is_read = false;

alter table public.notifications enable row level security;

drop policy if exists "notifications_select_own" on public.notifications;
create policy "notifications_select_own" on public.notifications
for select to authenticated
using (user_id = auth.uid());

drop policy if exists "notifications_update_own" on public.notifications;
create policy "notifications_update_own" on public.notifications
for update to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

drop policy if exists "notifications_admin_select" on public.notifications;
create policy "notifications_admin_select" on public.notifications
for select to authenticated
using (public.is_admin());

-- No direct client insert policy; inserts happen via SECURITY DEFINER RPC/helpers.

grant select, update on public.notifications to authenticated;

-- ---------------------------------------------------------------------------
-- Helper: create notification (admin/system only)
-- ---------------------------------------------------------------------------
create or replace function public.create_notification(
  p_user_id uuid,
  p_title text,
  p_message text,
  p_type text default 'info',
  p_metadata jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only administrators can create notifications.';
  end if;
  insert into public.notifications (user_id, title, message, type, metadata)
  values (
    p_user_id,
    coalesce(nullif(trim(p_title), ''), 'Notification'),
    coalesce(nullif(trim(p_message), ''), ''),
    case when p_type in ('info','success','warning','error','verification','account') then p_type else 'info' end,
    coalesce(p_metadata, '{}'::jsonb)
  );
end;
$$;

grant execute on function public.create_notification(uuid, text, text, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Access helpers: block suspended/rejected/pending; require verified.
-- (Kept compatible with existing 'Approved' account_status values.)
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
-- Audit helper with previous/new status
-- ---------------------------------------------------------------------------
create or replace function public.log_verification_action(
  p_student_id uuid,
  p_action text,
  p_reason text default null,
  p_metadata jsonb default '{}'::jsonb,
  p_previous_status text default null,
  p_new_status text default null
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
  insert into public.verification_actions (student_id, admin_id, action, reason, metadata, previous_status, new_status)
  values (
    p_student_id,
    auth.uid(),
    p_action,
    nullif(trim(coalesce(p_reason, '')), ''),
    coalesce(p_metadata, '{}'::jsonb),
    nullif(trim(coalesce(p_previous_status, '')), ''),
    nullif(trim(coalesce(p_new_status, '')), '')
  );
end;
$$;

-- Keep compatibility for old 4-arg calls.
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
  perform public.log_verification_action(p_student_id, p_action, p_reason, p_metadata, null, null);
end;
$$;

grant execute on function public.log_verification_action(uuid, text, text, jsonb, text, text) to authenticated;
grant execute on function public.log_verification_action(uuid, text, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Verify student (admin only) - checks official records; records audit + notification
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
  v_before public.profiles;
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

  select * into v_before from public.profiles where id = p_student_id;
  if v_before.id is null then
    raise exception 'Student account not found.';
  end if;
  if v_before.role <> 'student' then
    raise exception 'Only student accounts can be verified.';
  end if;

  select sr.* into v_record
  from public.student_records sr
  where upper(btrim(sr.registration_number)) = upper(btrim(coalesce(v_before.registration_number, '')))
    and regexp_replace(lower(btrim(sr.full_name)), '\s+', ' ', 'g')
        = regexp_replace(lower(btrim(coalesce(v_before.full_name, ''))), '\s+', ' ', 'g')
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

  perform public.log_verification_action(
    p_student_id,
    'Verify',
    p_reason,
    v_meta,
    'Verification: ' || coalesce(v_before.verification_status::text, 'Pending'),
    'Verification: Verified'
  );

  perform public.create_notification(
    p_student_id,
    'Account verified',
    'Your academic information was verified by an administrator. Your account may still require final approval before you can access protected features.',
    'verification',
    v_meta
  );

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reject / reset verification (admin only)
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
  v_before public.profiles;
  v_result public.profiles;
  v_note text := nullif(trim(coalesce(p_reason, '')), '');
  v_action text;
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

  select * into v_before from public.profiles where id = p_student_id and role = 'student';
  if v_before.id is null then
    raise exception 'Student account not found.';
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

  v_action := case when p_status = 'Rejected' then 'Reject' else 'ResetVerification' end;

  perform public.log_verification_action(
    p_student_id,
    v_action,
    p_reason,
    '{}'::jsonb,
    'Verification: ' || coalesce(v_before.verification_status::text, 'Pending'),
    'Verification: ' || p_status::text
  );

  if p_status = 'Rejected' then
    perform public.create_notification(
      p_student_id,
      'Verification rejected',
      'Your verification request was rejected. Reason: ' || v_note,
      'error',
      jsonb_build_object('reason', v_note)
    );
  end if;

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Account decisions: Approve / Reject / Suspend / Pending (admin only)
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
  v_before public.profiles;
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

  select * into v_before from public.profiles where id = target_user;
  if v_before.id is null then
    raise exception 'User not found.';
  end if;
  if v_before.role <> 'student' then
    raise exception 'Only student accounts use this approval workflow.';
  end if;
  if new_status = 'Approved' and v_before.verification_status <> 'Verified' then
    raise exception 'Verify the student against official records before approving the account.';
  end if;
  if new_status = 'Suspended' and v_note is null then
    -- allow but encourage reason; UI enforces. Keep non-blocking for compatibility.
    v_note := null;
  end if;

  v_action := case new_status::text
    when 'Approved' then 'Approve'
    when 'Rejected' then 'Reject'
    when 'Suspended' then 'Suspend'
    else 'SetPending'
  end;

  update public.profiles
  set account_status = new_status,
      account_status_note = v_note,
      suspended_reason = case when new_status = 'Suspended' then v_note else null end,
      suspended_at = case when new_status = 'Suspended' then now() else null end,
      suspended_by = case when new_status = 'Suspended' then auth.uid() else null end,
      updated_at = now()
  where id = target_user
  returning * into v_result;

  perform public.log_verification_action(
    target_user,
    v_action,
    new_note,
    jsonb_build_object('account_status_from', v_before.account_status, 'account_status_to', new_status),
    'Account: ' || coalesce(v_before.account_status::text, 'Pending'),
    'Account: ' || new_status::text
  );

  if new_status = 'Approved' then
    perform public.create_notification(
      target_user,
      'Account approved',
      'Your student account has been successfully verified and approved. You can now access your academic features.',
      'success',
      '{}'::jsonb
    );
  elsif new_status = 'Rejected' then
    perform public.create_notification(
      target_user,
      'Account not approved',
      coalesce('Your account approval request was rejected. Reason: ' || v_note, 'Your account approval request was rejected. Please contact the administrator.'),
      'error',
      jsonb_build_object('reason', v_note)
    );
  elsif new_status = 'Suspended' then
    perform public.create_notification(
      target_user,
      'Account suspended',
      coalesce('Your account has been suspended. Reason: ' || v_note, 'Your account has been suspended. Please contact the system administrator.'),
      'warning',
      jsonb_build_object('reason', v_note)
    );
  end if;

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reactivate suspended/rejected account (admin only)
-- ---------------------------------------------------------------------------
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
  v_before public.profiles;
  v_result public.profiles;
  v_note text := nullif(trim(coalesce(p_reason, '')), '');
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only administrators can reactivate student accounts.';
  end if;

  select * into v_before from public.profiles where id = p_student_id and role = 'student';
  if v_before.id is null then
    raise exception 'Student account not found.';
  end if;
  if v_before.account_status not in ('Suspended', 'Rejected') then
    raise exception 'Only suspended or rejected accounts can be reactivated.';
  end if;

  update public.profiles
  set account_status = 'Approved',
      account_status_note = v_note,
      suspended_reason = null,
      suspended_at = null,
      suspended_by = null,
      updated_at = now()
  where id = p_student_id
  returning * into v_result;

  perform public.log_verification_action(
    p_student_id,
    'Reactivate',
    p_reason,
    jsonb_build_object('account_status_from', v_before.account_status, 'account_status_to', 'Approved'),
    'Account: ' || coalesce(v_before.account_status::text, 'Pending'),
    'Account: Approved'
  );

  perform public.create_notification(
    p_student_id,
    'Account reactivated',
    'Your account has been reactivated by an administrator. If your verification was previously rejected, it may need re-verification.',
    'success',
    '{}'::jsonb
  );

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- View audit action logging (admin only)
-- ---------------------------------------------------------------------------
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
  perform public.log_verification_action(p_student_id, p_action, null, '{}'::jsonb, null, null);
end;
$$;

-- ---------------------------------------------------------------------------
-- Notification read RPC for student
-- ---------------------------------------------------------------------------
create or replace function public.mark_notifications_read()
returns void
language sql
security definer
set search_path = public
as $$
  update public.notifications
  set is_read = true
  where user_id = auth.uid() and is_read = false;
$$;

grant execute on function public.mark_notifications_read() to authenticated;

-- ---------------------------------------------------------------------------
-- Grants (re-assert)
-- ---------------------------------------------------------------------------
grant execute on function public.admin_verify_student(uuid, uuid, uuid, uuid, text) to authenticated;
grant execute on function public.admin_set_verification_status(uuid, public.verification_status, text) to authenticated;
grant execute on function public.admin_set_account_status(uuid, public.account_status, text) to authenticated;
grant execute on function public.admin_reactivate_student(uuid, text) to authenticated;
grant execute on function public.admin_log_verification_view(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Backfill: align existing status fields to the separated model
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from public.app_meta where key = 'student_verification_migration_done') then
    return;
  end if;
  insert into public.app_meta (key, value) values ('student_verification_migration_done', now()::text);

  -- For legacy rows created before verification split, keep them usable.
  update public.profiles
  set verification_status = case
        when verification_status = 'Verified' then 'Verified'::public.verification_status
        when account_status = 'Approved' then 'Verified'::public.verification_status
        when account_status = 'Rejected' then 'Rejected'::public.verification_status
        else 'Pending'::public.verification_status
      end,
      verification_requested_at = coalesce(verification_requested_at, created_at)
  where role = 'student';

  -- Copy suspension info from note if old suspended rows existed without explicit fields.
  update public.profiles
  set suspended_reason = coalesce(suspended_reason, account_status_note),
      suspended_at = coalesce(suspended_at, updated_at)
  where role = 'student' and account_status = 'Suspended';

end
$$;

commit;
