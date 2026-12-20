# Security & Verification Test Plan

This plan covers the 12 required scenarios. Steps marked **SQL** run in the Supabase SQL Editor (as `postgres`, bypassing RLS). Steps marked **APP** run in the browser. All tests must be performed in a **non-production / staging** database after taking a backup.

Do not disable RLS at any point. Do not delete student records.

---

## Pre-test setup

1. Back up the staging database.
2. Apply migrations in this order:
   `supabase_schema.sql` -> `enrolment_schema.sql` -> `academic_schema.sql` -> `verification_schema.sql` -> `student_verification_migration.sql` -> `auto_student_verification_migration.sql` -> `security_hardening_audit_fixes.sql`.
3. Confirm RLS is enabled:

```sql
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
order by tablename;
```

`profiles`, `logbook_entries`, `student_records`, `student_enrolments`, `enrolment_courses`, `verification_actions`, `notifications`, `app_meta` must all show `rowsecurity = true`.

4. Seed one official record with a known email (replace values):

```sql
insert into public.student_records (registration_number, full_name, email, is_active)
values ('STG/2026/001', 'Test Exact Student', 'exact@student.example', true)
on conflict (registration_number) do nothing;
```

5. Confirm no service-role key exists in frontend files:

```sh
grep -R "service_role\|SUPABASE_SERVICE_ROLE" *.html *.js
```

Only `seed_users.mjs` (Node script, not loaded by the browser) may reference `SUPABASE_SERVICE_ROLE_KEY`.

---

## 1. New registration — exact match auto-verifies

**APP**
- Register with full name `Test Exact Student`, regno `STG/2026/001`, email `exact@student.example`.
- Sign in. Expected: land on `student_dashboard.html` (or `my_academic.html` if no enrolment yet).

**SQL**
```sql
select id, full_name, registration_number, email, role,
       account_status, verification_status, verification_note
from public.profiles
where registration_number = 'STG/2026/001';
```
Expected: `account_status = Approved`, `verification_status = Verified`, `role = student`.

```sql
select action, reason, metadata
from public.verification_actions
where student_id = (select id from public.profiles where registration_number = 'STG/2026/001')
order by created_at desc;
```
Expected: `AutoVerify` with `matched = true`.

---

## 2. Duplicate regno

**APP**
- Attempt a second signup using regno `STG/2026/001` with a different email.

**SQL**
```sql
select count(*) from public.profiles where registration_number = 'STG/2026/001';
```
Expected: `1` (second signup blocked by unique index, or ambiguous case held for manual review).

Also verify the guard index exists:

```sql
select indexname from pg_indexes where tablename = 'profiles' and indexname = 'profiles_registration_number_unique';
```

If the index was skipped because pre-existing duplicates were found, confirm the notice in the migration output and resolve duplicates manually.

---

## 3. Invalid information — no match goes to manual review (never auto-approved)

**APP**
- Register with a registration number that does not exist in `student_records`, e.g. `NO/2026/999`, any name/email.

**SQL**
```sql
select account_status, verification_status, verification_reason
from public.profiles where registration_number = 'NO/2026/999';
```
Expected: `account_status = Pending`, `verification_status = Pending`, reason mentions manual review.

```sql
select action, metadata from public.verification_actions
where student_id = (select id from public.profiles where registration_number = 'NO/2026/999')
order by created_at desc limit 1;
```
Expected: `ManualReview` with `manual_review_required = true`.

**APP**
- Sign in as this user. Expected: redirected to `pending_approval.html`; cannot submit logbooks.

---

## 4. Valid official verification (email mismatch must NOT auto-verify)

**APP**
- Register with correct regno `STG/2026/001` and correct name but a **wrong email**.

**SQL**
```sql
select account_status, verification_status, verification_reason
from public.profiles where email = 'wrong@student.example';
```
Expected: `Pending` / `Pending` — email is part of the exact-match requirement.

---

## 5. Admin approval (verified + active)

**APP / SQL**
- As admin, verify the student from the Student Verification panel, then approve the account.

```sql
select account_status, verification_status from public.profiles where registration_number = 'NO/2026/999';
```
Expected: `verification_status = Verified`, `account_status = Approved` (or `Active`).

```sql
select action, admin_id, previous_status, new_status
from public.verification_actions
where student_id = (select id from public.profiles where registration_number = 'NO/2026/999')
order by created_at desc limit 3;
```
Expected: admin_id is non-null for `Verify`/`Approve`; every approval action is audited.

---

## 6. Admin rejection

**APP / SQL**
- As admin, reject an unverified/pending student.

```sql
select account_status, verification_status from public.profiles where registration_number = 'REJECT/2026/001';
```
Expected: `account_status = Rejected`; access blocked.

```sql
select action, admin_id from public.verification_actions
where student_id = (select id from public.profiles where registration_number = 'REJECT/2026/001')
order by created_at desc limit 1;
```
Expected: `Reject`, admin_id non-null.

---

## 7. Supervisor login and review

**APP**
- Sign in as a supervisor. Expected: `supervisor_dashboard.html`, review queue visible.
- Open a pending logbook and approve/reject with a comment.

**SQL**
```sql
select status, reviewed_by, reviewer_comment from public.logbook_entries where reviewed_by is not null limit 5;
```
Expected: `reviewed_by` is a supervisor/admin profile id, `status` in (`Approved`,`Rejected`), rejection has a comment.

Negative test — a student cannot review:

```sql
-- Run while authenticated as a student in the SQL editor with RLS:
select public.review_logbook('<entry-uuid>'::uuid, 'Approved'::public.logbook_status, 'x');
```
Expected: error `Only supervisors or admins can review logbooks.`

---

## 8. Student login

**APP**
- Sign in as a verified + approved student. Expected: dashboard loads; profile/regno/email match.
- Sign out, confirm redirect to `index.html`.

---

## 9. Unauthorized dashboard access

**APP**
- While signed in as a student, browse directly to `admin_dashboard.html` and `supervisor_dashboard.html`.
  Expected: redirect via `getLandingPage()` to the student's own page.
- While signed in as a supervisor, browse to `admin_dashboard.html`.
  Expected: redirect to supervisor dashboard.
- While signed in as an unverified student, browse to `student_dashboard.html`, `add_logbook_page.html`, `my_logbooks.html`, `my_status.html`, `student_report.html`.
  Expected: redirect to `pending_approval.html`.

---

## 10. Student role-change attempt

**APP / SQL (authenticated as the student)**
```sql
update public.profiles set role = 'admin' where id = auth.uid();
```
Expected: blocked (no self-update RLS policy + `prevent_self_privilege_change` trigger). Error mentions self role change.

```sql
update public.profiles set account_status = 'Approved' where id = auth.uid();
```
Expected: blocked by the same guard and by RLS.

Also confirm a developer cannot approve accounts:

```sql
-- authenticated as developer
select public.admin_set_account_status('<student-uuid>'::uuid, 'Approved'::public.account_status, 'x');
```
Expected: error `Only administrators can change student account status.`

---

## 11. Cross-student logbook access

**SQL (authenticated as student A)**
```sql
select count(*) from public.logbook_entries where user_id <> auth.uid();
```
Expected: `0` (RLS limits rows to own user).

Attempt to attach another student's enrolment:

```sql
insert into public.logbook_entries (user_id, date, activities, status, enrolment_id)
values (auth.uid(), now()::date, 'x', 'Pending',
        (select id from public.student_enrolments where student_id <> auth.uid() limit 1));
```
Expected: RLS `with check` failure on `logbook_entries_insert_student_own`.

Attempt to attach a course not assigned to self — expected: RLS failure.

---

## 12. RLS enforcement

Run as `anon`:

```sql
select count(*) from public.profiles;
select count(*) from public.logbook_entries;
select count(*) from public.notifications;
select count(*) from public.app_meta;
select * from public.lookup_student_record('STG/2026/001', 'Test Exact Student');
```
Expected: `permission denied` / `0` rows for tables; lookup function not executable by anon.

Run as an unapproved student:

```sql
select public.can_submit_logbook();
select public.is_approved_student();
```
Expected: `false`, `false`.

Confirm auto-verify RPC is not client-callable:

```sql
-- anon or authenticated
select public.auto_verify_student_registration(auth.uid());
```
Expected: `permission denied for function auto_verify_student_registration`.

---

## Static tests already performed in this repository

| Check | Result |
|---|---|
| `node --check` on `auth.js`, `logbook_service.js`, `admin.js`, `pending_approval.js`, `my_academic.js`, `review.js`, `supervisor_dashboard.js`, `student_dashboard.js`, `student_report.js`, `cloudinary.js` | PASS |
| Frontend references to `service_role` / `SUPABASE_SERVICE_ROLE_KEY` | None in browser-loaded files |
| HTML -> local script/link targets | All resolve |
| RPC/table names called by JS vs SQL definitions | All present |
| SQL migration `begin;`/`commit;` balance | 1 pair |

## Live tests not performed here

No Supabase instance, `psql`, Supabase CLI or Docker is available in this environment. All database/RLS scenarios above require execution in a staging Supabase project by an authorized operator. None were run against production.
