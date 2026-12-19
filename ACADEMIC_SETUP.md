# Academic Management & Student Enrolment — setup

This module extends the existing Smart Logbook system. It does not replace authentication, roles, dashboards or logbook functionality.

## Run order in Supabase SQL Editor

1. `supabase_schema.sql` — base auth, profiles, logbook tables, roles and RLS.
2. `enrolment_schema.sql` — approval status, courses, course applications and admin approval RPCs.
3. `academic_schema.sql` — academic management, official student records and verified enrolments.

All migrations are additive and idempotent. Existing accounts and logbooks are preserved by one-time backfills.

## What `academic_schema.sql` adds

- `academic_programmes`, `academic_years`, `academic_levels` — admin-managed reference data.
- `programme_courses` — courses officially offered by a programme.
- `student_records` — official roster used to check registration numbers at signup.
- `student_enrolments` — enrolment header (student + programme + year + level + status + history).
- `enrolment_courses` — courses assigned to an approved enrolment.
- Verification audit columns on `profiles` and enrolment/course links on `logbook_entries`.
- RLS policies: students read only their own data; supervisors keep logbook review; admins manage academic data.
- RPCs: `lookup_student_record`, `create_student_enrolment`, `admin_set_enrolment_status`, `admin_assign_course_to_enrolment`, and an extended `admin_set_account_status`.
- `can_submit_logbook()` replaces the old enrolment-only gate while still accepting legacy approved enrolments, so nobody is locked out.

## Important: populate the official roster

After running the migration, new signups are checked against `student_records`. The migration creates records for existing students automatically, but for **new** students an administrator must first add their official record in **Admin Console → Student Records**. The name and registration number must match exactly (case and extra spaces are ignored).

## Workflow

1. Admin adds official student records and academic reference data.
2. Student registers; the registration number/name is checked against the official roster.
3. Admin verifies the account in **Registrations**.
4. Admin creates an enrolment in **Academic Enrolments** and approves it.
5. Admin assigns courses to the approved enrolment.
6. Student sees the verified data in **My Academic**; logbook submission is enabled.
7. Supervisors continue reviewing logbooks as before.

## Compatibility notes

- The older `courses` + `enrolments` tables remain intact for backward compatibility. The old **Courses** and **Course Requests** admin tabs still work.
- The one-time backfill converts existing approved course enrolments into verified academic enrolments and assigns their courses.
- `profiles.account_status` remains the registration-verification source of truth; the new audit columns record who verified it and when.

## Files

- `academic_schema.sql` — migration to run once in Supabase.
- `logbook_service.js` — academic/verification/enrolment API and updated logbook gate.
- `admin_dashboard.html` / `admin.js` — Academic, Student Records and Academic Enrolments tabs.
- `my_academic.html` / `my_academic.js` — student academic profile, enrolment and assigned courses.
- `pending_approval.js` — sends approved students to `my_academic.html`.
- `student_dashboard.js` — prefers verified academic enrolment, falls back to the legacy course-request flow.
