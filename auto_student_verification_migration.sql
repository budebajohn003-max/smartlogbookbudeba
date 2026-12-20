-- Fully automated student verification (no manual admin approval for every student)
-- Run AFTER:
--   supabase_schema.sql
--   enrolment_schema.sql
--   academic_schema.sql
--   verification_schema.sql
--   student_verification_migration.sql
--
-- Safe to re-run (idempotent). Does NOT delete student/logbook/enrolment data.
--
-- What this does:
--  - Automatically verifies and activates student accounts at registration time
--    when registration number + full name match an active official student_records row.
--  - Stores verified programme from official record (when available).
--  - Records an audit trail entry (AutoVerify / AutoReject) and in-app notification.
--  - Blocks/marks non-matching registrations as rejected with a clear reason.
--  - Keeps admin controls for exceptions (suspend/reactivate/manual correction).

begin;

-- Allow automated audit action names.
alter table public.verification_actions
  drop constraint if exists verification_actions_action_check;

alter table public.verification_actions
  add constraint verification_actions_action_check check (
    action in (
      'ViewDetails', 'ViewHistory',
      'Verify', 'Approve', 'Reject', 'Suspend', 'Reactivate', 'ResetVerification',
      'AutoVerify', 'AutoReject'
    )
  );

-- ---------------------------------------------------------------------------
-- Core auto-verification function
-- ---------------------------------------------------------------------------
create or replace function public.auto_verify_student_registration(p_profile_id uuid)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile public.profiles;
  v_record public.student_records;
  v_programme uuid;
  v_year uuid;
  v_level uuid;
  v_reason text;
  v_has_academic boolean := (to_regclass('public.student_records') is not null);
begin
  select * into v_profile
  from public.profiles
  where id = p_profile_id
  for update;

  if v_profile.id is null then
    raise exception 'Profile not found.';
  end if;

  -- Only automate student accounts. Staff/admin accounts are managed separately.
  if v_profile.role <> 'student' then
    return v_profile;
  end if;

  -- If an admin already handled this account, do not override it.
  if v_profile.account_status = 'Suspended' then
    return v_profile;
  end if;

  -- If official-records table is not deployed yet, leave account pending (safe fallback).
  if not v_has_academic then
    return v_profile;
  end if;

  select sr.* into v_record
  from public.student_records sr
  where upper(btrim(sr.registration_number)) = upper(btrim(coalesce(v_profile.registration_number, '')))
    and regexp_replace(lower(btrim(sr.full_name)), '\s+', ' ', 'g')
        = regexp_replace(lower(btrim(coalesce(v_profile.full_name, ''))), '\s+', ' ', 'g')
    and sr.is_active = true
  limit 1;

  if v_record.id is null then
    v_reason := 'Automatic verification failed: registration number and full name did not match an official student record.';

    update public.profiles
    set verification_status = 'Rejected',
        verification_reason = v_reason,
        verification_note = v_reason,
        account_status = 'Rejected',
        account_status_note = v_reason,
        verified_by = null,
        verified_at = now(),
        verification_requested_at = coalesce(verification_requested_at, created_at, now()),
        updated_at = now()
    where id = v_profile.id
    returning * into v_profile;

    insert into public.verification_actions (student_id, admin_id, action, reason, previous_status, new_status, metadata)
    values (
      v_profile.id,
      null,
      'AutoReject',
      v_reason,
      'Pending',
      'Rejected',
      jsonb_build_object('source', 'auto_registration', 'matched', false)
    );

    insert into public.notifications (user_id, title, message, type, metadata)
    values (
      v_profile.id,
      'Verification unsuccessful',
      v_reason || ' Please contact the administrator to correct your official record or registration details.',
      'error',
      jsonb_build_object('source', 'auto_registration')
    );

    return v_profile;
  end if;

  v_programme := coalesce(v_record.programme_id, v_profile.verified_programme_id);
  v_year := coalesce(
    v_profile.verified_academic_year_id,
    (select ay.id from public.academic_years ay where ay.is_active = true order by ay.label desc limit 1)
  );
  v_level := coalesce(
    v_profile.verified_level_id,
    (select al.id from public.academic_levels al where al.is_active = true order by al.sort_order asc, al.code asc limit 1)
  );

  update public.profiles
  set verification_status = 'Verified',
      verification_reason = null,
      verification_note = 'Automatically verified against official student records.',
      verified_by = null,
      verified_at = now(),
      verification_requested_at = coalesce(verification_requested_at, created_at, now()),
      verified_programme_id = v_programme,
      verified_academic_year_id = v_year,
      verified_level_id = v_level,
      account_status = 'Approved',
      account_status_note = 'Automatically approved after successful record match.',
      suspended_reason = null,
      suspended_at = null,
      suspended_by = null,
      updated_at = now()
  where id = v_profile.id
  returning * into v_profile;

  insert into public.verification_actions (student_id, admin_id, action, reason, previous_status, new_status, metadata)
  values (
    v_profile.id,
    null,
    'AutoVerify',
    'Automatically verified and approved after matching official student records.',
    'Pending',
    'Verified/Approved',
    jsonb_build_object(
      'source', 'auto_registration',
      'matched', true,
      'official_record_id', v_record.id,
      'registration_number', v_record.registration_number,
      'full_name', v_record.full_name,
      'programme_id', v_programme,
      'academic_year_id', v_year,
      'level_id', v_level
    )
  );

  insert into public.notifications (user_id, title, message, type, metadata)
  values (
    v_profile.id,
    'Account verified automatically',
    'Your registration details matched the official student records. Your account has been verified and activated.',
    'success',
    jsonb_build_object('source', 'auto_registration')
  );

  return v_profile;
end;
$$;

grant execute on function public.auto_verify_student_registration(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Update signup trigger to auto-verify on profile creation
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
  v_profile_id uuid;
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
        updated_at = now()
  returning id into v_profile_id;

  -- Auto-verify/activate students when official record matches.
  perform public.auto_verify_student_registration(v_profile_id);

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row
execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Backfill: auto-verify existing pending students who match official records
-- (does not touch suspended accounts)
-- ---------------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in
    select p.id
    from public.profiles p
    where p.role = 'student'
      and p.account_status <> 'Suspended'
      and (
        p.verification_status is distinct from 'Verified'
        or p.account_status is distinct from 'Approved'
      )
  loop
    perform public.auto_verify_student_registration(r.id);
  end loop;
end
$$;

commit;
