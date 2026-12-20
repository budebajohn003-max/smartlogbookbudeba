-- Smart Logbook — Final Security Hardening & Verification Correction
--
-- Run AFTER, in this order:
--   supabase_schema.sql
--   enrolment_schema.sql
--   academic_schema.sql
--   verification_schema.sql
--   student_verification_migration.sql
--   auto_student_verification_migration.sql
--
-- Additive and idempotent. No table drops, no row deletes, no role resets.
-- RLS stays enabled. Every object created here can be reversed by dropping it.
-- BACK UP THE DATABASE BEFORE RUNNING IN PRODUCTION.
--
-- NOTE: ALTER TYPE ... ADD VALUE is placed outside the transaction because some
-- PostgreSQL versions do not allow the new enum value to be used before commit.

alter type public.user_role add value if not exists 'developer';
alter type public.account_status add value if not exists 'Active';

begin;

-- ===========================================================================
-- 1) AUDIT CONSTRAINT — allow every action emitted by the migration chain
--    (student_verification_migration.sql emits 'SetPending'; the old check did
--     not include it, so admin account resets could fail.)
-- ===========================================================================
alter table public.verification_actions
  drop constraint if exists verification_actions_action_check;

alter table public.verification_actions
  add constraint verification_actions_action_check check (
    action in (
      'ViewDetails', 'ViewHistory',
      'Verify', 'Approve', 'Reject', 'Suspend', 'Reactivate', 'ResetVerification',
      'SetPending', 'AutoVerify', 'AutoReject',
      'ManualReview', 'SecurityHardening'
    )
  );

-- ===========================================================================
-- 2) REMEDIATE OLD AUTO-REJECTED ACCOUNTS -> PENDING MANUAL REVIEW (runs once)
--    Accounts that were auto-rejected and never handled by an admin are moved
--    back to Pending so an administrator can review them. No account is deleted.
-- ===========================================================================
do $remediate$
begin
  if not exists (select 1 from public.app_meta where key = 'security_hardening_autoreject_remediation_done') then

    insert into public.verification_actions
      (student_id, admin_id, action, reason, previous_status, new_status, metadata)
    select
      p.id,
      null,
      'SecurityHardening',
      'Previous automatic rejection converted to pending manual admin review.',
      'Verification: Rejected / Account: Rejected',
      'Verification: Pending / Account: Pending',
      jsonb_build_object('source', 'security_hardening', 'reason', 'auto_reject_remediation')
    from public.profiles p
    where p.verification_status = 'Rejected'
      and exists (
        select 1 from public.verification_actions va
        where va.student_id = p.id and va.action = 'AutoReject'
      )
      and not exists (
        select 1 from public.verification_actions va
        where va.student_id = p.id
          and va.action in ('Verify','Approve','Reject','Suspend','Reactivate','ResetVerification','SetPending')
          and va.created_at > (
            select min(va2.created_at) from public.verification_actions va2
            where va2.student_id = p.id and va2.action = 'AutoReject'
          )
      );

    update public.profiles p
    set verification_status = 'Pending',
        verification_reason = 'Previous automatic rejection converted to pending manual admin review.',
        verification_note = concat_ws(' | ', p.verification_note, 'Converted to manual review by security hardening migration.'),
        account_status = 'Pending',
        account_status_note = 'Converted from automatic rejection to manual admin review.',
        verified_by = null,
        verified_at = null,
        updated_at = now()
    where p.verification_status = 'Rejected'
      and exists (
        select 1 from public.verification_actions va
        where va.student_id = p.id and va.action = 'AutoReject'
      )
      and not exists (
        select 1 from public.verification_actions va
        where va.student_id = p.id
          and va.action in ('Verify','Approve','Reject','Suspend','Reactivate','ResetVerification','SetPending')
          and va.created_at > (
            select min(va2.created_at) from public.verification_actions va2
            where va2.student_id = p.id and va2.action = 'AutoReject'
          )
      );

    insert into public.app_meta (key, value)
    values ('security_hardening_autoreject_remediation_done', now()::text);
  end if;
end
$remediate$;

-- ===========================================================================
-- 3) FINAL AUTO-VERIFICATION
--    Exact + unique match on registration number, normalized full name AND
--    official email. No match / duplicate / ambiguous => Pending manual review.
--    Never auto-approves or auto-rejects an unmatched student.
-- ===========================================================================
create or replace function public.auto_verify_student_registration(p_profile_id uuid)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile public.profiles;
  v_record public.student_records;
  v_match_count integer := 0;
  v_reason text;
  v_has_records boolean := (to_regclass('public.student_records') is not null);
begin
  select * into v_profile from public.profiles where id = p_profile_id for update;

  if v_profile.id is null then
    raise exception 'Profile not found.';
  end if;
  if v_profile.role <> 'student' then
    return v_profile;
  end if;
  if v_profile.account_status = 'Suspended' then
    return v_profile;
  end if;
  if not v_has_records then
    return v_profile;
  end if;

  -- Reliable match requires ALL THREE identity fields plus an active roster row.
  select count(*) into v_match_count
  from public.student_records sr
  where upper(btrim(sr.registration_number)) = upper(btrim(coalesce(v_profile.registration_number, '')))
    and regexp_replace(lower(btrim(sr.full_name)), '\s+', ' ', 'g')
        = regexp_replace(lower(btrim(coalesce(v_profile.full_name, ''))), '\s+', ' ', 'g')
    and sr.email is not null
    and lower(btrim(sr.email)) = lower(btrim(coalesce(v_profile.email, '')))
    and sr.is_active = true;

  -- EXACT + UNIQUE match => auto verify and activate.
  if v_match_count = 1 then

    select sr.* into v_record
    from public.student_records sr
    where upper(btrim(sr.registration_number)) = upper(btrim(coalesce(v_profile.registration_number, '')))
      and regexp_replace(lower(btrim(sr.full_name)), '\s+', ' ', 'g')
          = regexp_replace(lower(btrim(coalesce(v_profile.full_name, ''))), '\s+', ' ', 'g')
      and sr.email is not null
      and lower(btrim(sr.email)) = lower(btrim(coalesce(v_profile.email, '')))
      and sr.is_active = true
    limit 1;

    update public.profiles
    set verification_status = 'Verified',
        verification_reason = null,
        verification_note = 'Automatically verified against official student records.',
        verified_by = null,
        verified_at = now(),
        verification_requested_at = coalesce(verification_requested_at, created_at, now()),
        verified_programme_id = coalesce(v_record.programme_id, v_profile.verified_programme_id),
        verified_academic_year_id = coalesce(
          v_profile.verified_academic_year_id,
          (select ay.id from public.academic_years ay where ay.is_active = true order by ay.label desc limit 1)
        ),
        verified_level_id = coalesce(
          v_profile.verified_level_id,
          (select al.id from public.academic_levels al where al.is_active = true order by al.sort_order asc, al.code asc limit 1)
        ),
        account_status = 'Approved',
        account_status_note = 'Automatically approved after exact unique official-record match.',
        suspended_reason = null,
        suspended_at = null,
        suspended_by = null,
        updated_at = now()
    where id = v_profile.id
    returning * into v_profile;

    insert into public.verification_actions
      (student_id, admin_id, action, reason, previous_status, new_status, metadata)
    values (
      v_profile.id,
      null,
      'AutoVerify',
      'Automatically verified and approved after exact unique match (regno + name + email) against official student records.',
      'Verification: Pending / Account: Pending',
      'Verification: Verified / Account: Approved',
      jsonb_build_object(
        'source', 'auto_registration',
        'matched', true,
        'match_count', 1,
        'official_record_id', v_record.id,
        'registration_number', v_record.registration_number,
        'full_name', v_record.full_name,
        'programme_id', v_record.programme_id
      )
    );

    insert into public.notifications (user_id, title, message, type, metadata)
    values (
      v_profile.id,
      'Account verified automatically',
      'Your registration details exactly matched the official student records. Your account has been verified and activated.',
      'success',
      jsonb_build_object('source', 'auto_registration', 'matched', true)
    );

    return v_profile;
  end if;

  -- NO MATCH / DUPLICATE / AMBIGUOUS => manual admin review.
  if v_match_count > 1 then
    v_reason := 'Automatic verification could not be completed: multiple official records matched the submitted details. An administrator will review your registration manually.';
  else
    v_reason := 'Automatic verification could not be completed: no exact official record match (registration number, full name and email). An administrator will review your registration manually.';
  end if;

  update public.profiles
  set verification_status = 'Pending',
      verification_reason = v_reason,
      verification_note = v_reason,
      account_status = 'Pending',
      account_status_note = v_reason,
      verified_by = null,
      verified_at = null,
      verification_requested_at = coalesce(verification_requested_at, created_at, now()),
      updated_at = now()
  where id = v_profile.id
  returning * into v_profile;

  insert into public.verification_actions
    (student_id, admin_id, action, reason, previous_status, new_status, metadata)
  values (
    v_profile.id,
    null,
    'ManualReview',
    v_reason,
    'Verification: Pending / Account: Pending',
    'Verification: Pending / Account: Pending (Manual review required)',
    jsonb_build_object(
      'source', 'auto_registration',
      'matched', false,
      'match_count', v_match_count,
      'manual_review_required', true
    )
  );

  insert into public.notifications (user_id, title, message, type, metadata)
  values (
    v_profile.id,
    'Manual verification required',
    v_reason,
    'warning',
    jsonb_build_object('source', 'auto_registration', 'match_count', v_match_count)
  );

  return v_profile;
end;
$$;

-- The auto-verify function must only be callable by the SECURITY DEFINER signup trigger.
revoke all on function public.auto_verify_student_registration(uuid) from public, anon, authenticated;

-- ===========================================================================
-- 4) OFFICIAL LOOKUP — no anonymous roster enumeration
--    Remains available to authenticated admins for manual verification.
-- ===========================================================================
revoke all on function public.lookup_student_record(text, text) from public, anon;
grant execute on function public.lookup_student_record(text, text) to authenticated;

-- ===========================================================================
-- 5) PROFILE HARDENING — no self role/status changes, no duplicate regno
-- ===========================================================================
drop policy if exists "profiles_insert_own" on public.profiles;
drop policy if exists "profiles_update_own" on public.profiles;
alter table public.profiles enable row level security;

drop policy if exists "profiles_admin_update" on public.profiles;
create policy "profiles_admin_update" on public.profiles
for update to authenticated
using (public.is_admin())
with check (public.is_admin());

create or replace function public.prevent_self_privilege_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null
     and new.id = auth.uid()
     and (
       new.role is distinct from old.role
       or new.account_status is distinct from old.account_status
       or new.verification_status is distinct from old.verification_status
       or new.verified_by is distinct from old.verified_by
     ) then
    raise exception 'You cannot change your own role or approval status.';
  end if;
  return new;
end;
$$;

drop trigger if exists prevent_self_privilege_change on public.profiles;
create trigger prevent_self_privilege_change
before update on public.profiles
for each row execute function public.prevent_self_privilege_change();

-- Guard: only create the unique index when existing data has no duplicates.
do $dupes$
declare v_dupes integer;
begin
  select count(*) into v_dupes
  from (
    select upper(btrim(registration_number))
    from public.profiles
    where nullif(btrim(coalesce(registration_number, '')), '') is not null
    group by 1
    having count(*) > 1
  ) d;

  if v_dupes = 0 then
    create unique index if not exists profiles_registration_number_unique
      on public.profiles ((upper(btrim(registration_number))))
      where nullif(btrim(coalesce(registration_number, '')), '') is not null;
  else
    raise notice 'SKIPPED profiles_registration_number_unique: % duplicate registration number(s) found. Resolve manually then re-run.', v_dupes;
  end if;
end
$dupes$;

-- ===========================================================================
-- 6) ACCESS HELPERS — accept 'Active' as canonical active name; keep 'Approved'
-- ===========================================================================
create or replace function public.is_approved_registration()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.role = 'student'
      and p.account_status::text in ('Approved', 'Active')
      and p.verification_status = 'Verified'
  );
$$;

create or replace function public.is_approved_student()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.role = 'student'
      and p.account_status::text in ('Approved', 'Active')
      and p.verification_status = 'Verified'
      and (
        exists (select 1 from public.enrolments e where e.student_id = p.id and e.status = 'Approved')
        or exists (select 1 from public.student_enrolments se where se.student_id = p.id and se.status = 'Approved' and se.is_current = true)
      )
  );
$$;

create or replace function public.can_submit_logbook()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.role = 'student'
      and p.account_status::text in ('Approved', 'Active')
      and p.verification_status = 'Verified'
      and (
        exists (select 1 from public.student_enrolments se where se.student_id = p.id and se.status = 'Approved' and se.is_current = true)
        or exists (select 1 from public.enrolments e where e.student_id = p.id and e.status = 'Approved')
      )
  );
$$;

-- ===========================================================================
-- 7) DEVELOPER ROLE — academic data management only; no verification powers
-- ===========================================================================
create or replace function public.is_academic_manager()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role in ('admin', 'developer')
  );
$$;
grant execute on function public.is_academic_manager() to authenticated;

-- Academic reference tables: manager write access.
drop policy if exists "academic_programmes_admin_write" on public.academic_programmes;
create policy "academic_programmes_admin_write" on public.academic_programmes
for all to authenticated using (public.is_academic_manager()) with check (public.is_academic_manager());

drop policy if exists "academic_years_admin_write" on public.academic_years;
create policy "academic_years_admin_write" on public.academic_years
for all to authenticated using (public.is_academic_manager()) with check (public.is_academic_manager());

drop policy if exists "academic_levels_admin_write" on public.academic_levels;
create policy "academic_levels_admin_write" on public.academic_levels
for all to authenticated using (public.is_academic_manager()) with check (public.is_academic_manager());

drop policy if exists "programme_courses_admin_write" on public.programme_courses;
create policy "programme_courses_admin_write" on public.programme_courses
for all to authenticated using (public.is_academic_manager()) with check (public.is_academic_manager());

drop policy if exists "student_records_admin_all" on public.student_records;
create policy "student_records_admin_all" on public.student_records
for all to authenticated using (public.is_academic_manager()) with check (public.is_academic_manager());

drop policy if exists "student_enrolments_admin_write" on public.student_enrolments;
create policy "student_enrolments_admin_write" on public.student_enrolments
for all to authenticated using (public.is_academic_manager()) with check (public.is_academic_manager());

drop policy if exists "enrolment_courses_admin_write" on public.enrolment_courses;
create policy "enrolment_courses_admin_write" on public.enrolment_courses
for all to authenticated using (public.is_academic_manager()) with check (public.is_academic_manager());

-- Academic-management RPCs also accept developer (admin remains fully privileged).
create or replace function public.admin_create_course(
  p_code text, p_name text, p_department text default null,
  p_description text default null, p_duration_months integer default null
)
returns public.courses language plpgsql security definer set search_path = public as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_name text := trim(coalesce(p_name, ''));
  v_result public.courses;
begin
  if auth.uid() is null or not public.is_academic_manager() then
    raise exception 'Only administrators or developers can add courses.';
  end if;
  if v_code = '' or v_name = '' then raise exception 'Course code and name are required.'; end if;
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
  p_id uuid, p_code text, p_name text, p_department text default null,
  p_description text default null, p_duration_months integer default null, p_is_active boolean default true
)
returns public.courses language plpgsql security definer set search_path = public as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_name text := trim(coalesce(p_name, ''));
  v_result public.courses;
begin
  if auth.uid() is null or not public.is_academic_manager() then
    raise exception 'Only administrators or developers can manage courses.';
  end if;
  if v_code = '' or v_name = '' then raise exception 'Course code and name are required.'; end if;
  if exists (select 1 from public.courses where upper(code) = v_code and id <> p_id) then
    raise exception 'A course with that code already exists.';
  end if;
  update public.courses
  set code = v_code, name = v_name,
      department = nullif(trim(coalesce(p_department, '')), ''),
      description = nullif(trim(coalesce(p_description, '')), ''),
      duration_months = p_duration_months, is_active = p_is_active, updated_at = now()
  where id = p_id returning * into v_result;
  if v_result.id is null then raise exception 'Course not found.'; end if;
  return v_result;
end;
$$;

create or replace function public.create_student_enrolment(
  p_student_id uuid, p_programme_id uuid, p_academic_year_id uuid, p_level_id uuid
)
returns public.student_enrolments language plpgsql security definer set search_path = public as $$
declare v_result public.student_enrolments;
begin
  if auth.uid() is null or not public.is_academic_manager() then
    raise exception 'Only administrators or developers can create enrolments.';
  end if;
  insert into public.student_enrolments (student_id, programme_id, academic_year_id, level_id, status)
  values (p_student_id, p_programme_id, p_academic_year_id, p_level_id, 'Pending')
  returning * into v_result;
  return v_result;
end;
$$;

create or replace function public.admin_set_enrolment_status(
  p_enrolment_id uuid, new_status public.enrolment_status, new_comment text default null
)
returns public.student_enrolments language plpgsql security definer set search_path = public as $$
declare v_result public.student_enrolments; v_student uuid;
begin
  if auth.uid() is null or not public.is_academic_manager() then
    raise exception 'Only administrators or developers can review enrolments.';
  end if;
  if new_status not in ('Approved', 'Rejected') then
    raise exception 'Enrolment status must be Approved or Rejected.';
  end if;
  if new_status = 'Rejected' and coalesce(trim(new_comment), '') = '' then
    raise exception 'A reason is required when rejecting an enrolment.';
  end if;
  select student_id into v_student from public.student_enrolments where id = p_enrolment_id;
  if v_student is null then raise exception 'Enrolment not found.'; end if;
  if new_status = 'Approved' then
    update public.student_enrolments set is_current = false where student_id = v_student and id <> p_enrolment_id;
  end if;
  update public.student_enrolments
  set status = new_status,
      reviewer_comment = nullif(trim(coalesce(new_comment, '')), ''),
      verified_by = auth.uid(), verified_at = now(),
      is_current = (new_status = 'Approved'), updated_at = now()
  where id = p_enrolment_id returning * into v_result;
  return v_result;
end;
$$;

create or replace function public.admin_assign_course_to_enrolment(
  p_enrolment_id uuid, p_course_id uuid
)
returns public.enrolment_courses language plpgsql security definer set search_path = public as $$
declare v_status public.enrolment_status; v_active boolean; v_result public.enrolment_courses;
begin
  if auth.uid() is null or not public.is_academic_manager() then
    raise exception 'Only administrators or developers can assign courses.';
  end if;
  select status into v_status from public.student_enrolments where id = p_enrolment_id;
  if v_status is null then raise exception 'Enrolment not found.'; end if;
  if v_status <> 'Approved' then raise exception 'Courses can only be assigned to an approved enrolment.'; end if;
  select is_active into v_active from public.courses where id = p_course_id;
  if v_active is null then raise exception 'Course not found.'; end if;
  if not v_active then raise exception 'Cannot assign an inactive course.'; end if;
  insert into public.enrolment_courses (enrolment_id, course_id, assigned_by)
  values (p_enrolment_id, p_course_id, auth.uid())
  on conflict (enrolment_id, course_id)
  do update set assigned_by = excluded.assigned_by, assigned_at = now()
  returning * into v_result;
  return v_result;
end;
$$;

-- ===========================================================================
-- 8) NOTIFICATIONS — students may only flip is_read, never edit content
-- ===========================================================================
create or replace function public.protect_notification_content()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.title is distinct from old.title
     or new.message is distinct from old.message
     or new.type is distinct from old.type
     or new.user_id is distinct from old.user_id
     or new.metadata is distinct from old.metadata then
    raise exception 'Notification content cannot be modified.';
  end if;
  return new;
end;
$$;

drop trigger if exists protect_notification_content on public.notifications;
create trigger protect_notification_content
before update on public.notifications
for each row execute function public.protect_notification_content();

-- ===========================================================================
-- 9) APP_META — enable RLS and restrict guard keys to admins only
-- ===========================================================================
alter table public.app_meta enable row level security;
revoke all on public.app_meta from anon;
drop policy if exists "app_meta_admin_all" on public.app_meta;
create policy "app_meta_admin_all" on public.app_meta
for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select on public.app_meta to authenticated;

-- ===========================================================================
-- 10) LOGBOOK ACADEMIC RECORD OWNERSHIP
--     A student may only attach their own enrolment and their own assigned course.
-- ===========================================================================
drop policy if exists "logbook_entries_insert_student_own" on public.logbook_entries;
create policy "logbook_entries_insert_student_own" on public.logbook_entries
for insert to authenticated
with check (
  user_id = auth.uid()
  and public.can_submit_logbook()
  and status = 'Pending'
  and reviewed_by is null and reviewed_at is null and reviewer_comment is null
  and (
    enrolment_id is null
    or exists (
      select 1 from public.student_enrolments se
      where se.id = enrolment_id and se.student_id = auth.uid() and se.status = 'Approved'
    )
  )
  and (
    course_id is null
    or exists (
      select 1 from public.enrolment_courses ec
      join public.student_enrolments se on se.id = ec.enrolment_id
      where ec.course_id = course_id and se.student_id = auth.uid()
    )
    or exists (
      select 1 from public.student_enrolments se
      join public.programme_courses pc on pc.programme_id = se.programme_id
      where se.student_id = auth.uid() and pc.course_id = course_id
    )
  )
);

drop policy if exists "logbook_entries_update_own_pending" on public.logbook_entries;
create policy "logbook_entries_update_own_pending" on public.logbook_entries
for update to authenticated
using (user_id = auth.uid() and public.can_submit_logbook() and status = 'Pending')
with check (
  user_id = auth.uid() and public.can_submit_logbook() and status = 'Pending'
  and reviewed_by is null and reviewed_at is null and reviewer_comment is null
  and (
    enrolment_id is null
    or exists (
      select 1 from public.student_enrolments se
      where se.id = enrolment_id and se.student_id = auth.uid()
    )
  )
  and (
    course_id is null
    or exists (
      select 1 from public.enrolment_courses ec
      join public.student_enrolments se on se.id = ec.enrolment_id
      where ec.course_id = course_id and se.student_id = auth.uid()
    )
  )
);

-- ===========================================================================
-- 11) SUBMIT_ENROLMENT — require verified + active account
-- ===========================================================================
create or replace function public.submit_enrolment(p_course_id uuid)
returns public.enrolments language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_status text;
  v_verified boolean;
  v_course_active boolean;
  v_existing public.enrolments;
  v_result public.enrolments;
begin
  if v_user is null then raise exception 'Authentication required.'; end if;

  select p.account_status::text, (p.verification_status = 'Verified')
    into v_status, v_verified
  from public.profiles p where p.id = v_user;

  if v_status is null or v_status not in ('Approved', 'Active') or not coalesce(v_verified, false) then
    raise exception 'Your account must be verified and approved by an administrator before you can enrol in a course.';
  end if;

  select is_active into v_course_active from public.courses where id = p_course_id;
  if v_course_active is null then raise exception 'Course not found.'; end if;
  if not v_course_active then raise exception 'This course is no longer open for enrolment.'; end if;

  select * into v_existing
  from public.enrolments where student_id = v_user and course_id = p_course_id;

  if found then
    if v_existing.status = 'Approved' then
      raise exception 'You are already enrolled and verified in this course.';
    elsif v_existing.status = 'Pending' then
      return v_existing;
    else
      update public.enrolments
      set status = 'Pending', reviewer_comment = null, verified_by = null, verified_at = null, updated_at = now()
      where id = v_existing.id returning * into v_result;
      return v_result;
    end if;
  end if;

  insert into public.enrolments (student_id, course_id, status)
  values (v_user, p_course_id, 'Pending') returning * into v_result;
  return v_result;
end;
$$;

-- ===========================================================================
-- 12) FINAL ADMIN ACCOUNT RPCs — self-guard, verification guard, audit
-- ===========================================================================
create or replace function public.admin_set_account_status(
  target_user uuid, new_status public.account_status, new_note text default null
)
returns public.profiles language plpgsql security definer set search_path = public as $$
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
  if new_status::text not in ('Pending','Approved','Rejected','Suspended','Active') then
    raise exception 'Invalid account status.';
  end if;

  select * into v_before from public.profiles where id = target_user;
  if v_before.id is null then raise exception 'User not found.'; end if;
  if v_before.role <> 'student' then
    raise exception 'Only student accounts use this approval workflow.';
  end if;
  if new_status::text in ('Approved','Active') and v_before.verification_status <> 'Verified' then
    raise exception 'Verify the student against official records before approving the account.';
  end if;

  v_action := case new_status::text
    when 'Approved' then 'Approve'
    when 'Active' then 'Approve'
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
  where id = target_user returning * into v_result;

  perform public.log_verification_action(
    target_user, v_action, new_note,
    jsonb_build_object('account_status_from', v_before.account_status, 'account_status_to', new_status),
    'Account: ' || coalesce(v_before.account_status::text, 'Pending'),
    'Account: ' || new_status::text
  );

  if new_status::text in ('Approved','Active') then
    perform public.create_notification(target_user, 'Account approved',
      'Your student account has been verified and approved. You can now access academic features.', 'success', '{}'::jsonb);
  elsif new_status = 'Rejected' then
    perform public.create_notification(target_user, 'Account not approved',
      coalesce('Your account approval request was rejected. Reason: ' || v_note, 'Your account approval request was rejected. Please contact the administrator.'),
      'error', jsonb_build_object('reason', v_note));
  elsif new_status = 'Suspended' then
    perform public.create_notification(target_user, 'Account suspended',
      coalesce('Your account has been suspended. Reason: ' || v_note, 'Your account has been suspended. Please contact the administrator.'),
      'warning', jsonb_build_object('reason', v_note));
  else
    perform public.create_notification(target_user, 'Account pending review',
      'Your account is pending administrator review.', 'info', '{}'::jsonb);
  end if;

  return v_result;
end;
$$;

create or replace function public.admin_reactivate_student(
  p_student_id uuid, p_reason text default null
)
returns public.profiles language plpgsql security definer set search_path = public as $$
declare v_result public.profiles;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only administrators can reactivate student accounts.';
  end if;
  if p_student_id = auth.uid() then
    raise exception 'You cannot reactivate your own account.';
  end if;
  if not exists (
    select 1 from public.profiles where id = p_student_id and verification_status = 'Verified'
  ) then
    raise exception 'Student must be verified against official records before reactivation.';
  end if;

  update public.profiles
  set account_status = 'Approved',
      account_status_note = nullif(trim(coalesce(p_reason, '')), ''),
      suspended_reason = null, suspended_at = null, suspended_by = null,
      updated_at = now()
  where id = p_student_id
    and role = 'student'
    and account_status in ('Suspended', 'Rejected')
  returning * into v_result;

  if v_result.id is null then
    raise exception 'Student account is not suspended or rejected.';
  end if;

  perform public.log_verification_action(
    p_student_id, 'Reactivate', p_reason,
    jsonb_build_object('account_status_to', 'Approved'),
    'Account: Suspended/Rejected', 'Account: Approved'
  );
  return v_result;
end;
$$;

-- ===========================================================================
-- 13) GRANTS — privileged RPCs remain authenticated-only, never anon
-- ===========================================================================
revoke all on function public.create_notification(uuid, text, text, text, jsonb) from public, anon;
grant execute on function public.create_notification(uuid, text, text, text, jsonb) to authenticated;

revoke all on function public.mark_notifications_read() from public, anon;
grant execute on function public.mark_notifications_read() to authenticated;

revoke all on function public.log_verification_action(uuid, text, text, jsonb, text, text) from public, anon;
grant execute on function public.log_verification_action(uuid, text, text, jsonb, text, text) to authenticated;

commit;

-- Reversibility note:
--   * Drop the added enum values only in a dedicated maintenance window (PostgreSQL
--     has no safe generic DROP VALUE for enums).
--   * Drop triggers: prevent_self_privilege_change, protect_notification_content.
--   * Drop index: profiles_registration_number_unique.
--   * Drop policies listed above and restore prior definitions from the source migrations.
--   * No data was deleted by this migration.
