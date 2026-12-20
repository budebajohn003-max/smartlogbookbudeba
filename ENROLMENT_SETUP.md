# Student enrolment + approval setup

The frontend for self-registration, admin approval, course catalogue, and enrolment verification is included in this repo. The database changes must be applied once in Supabase.

## 1. Apply the database migration

1. Open your Supabase project → **SQL Editor**.
2. Paste the entire contents of `enrolment_schema.sql` and run it.
3. If this is a brand-new project, run `supabase_schema.sql` first, then `enrolment_schema.sql`, then `academic_schema.sql` and `verification_schema.sql` for the full academic and verification workflow (see `ACADEMIC_SETUP.md`).

The migration is idempotent. It:
- adds `account_status` (`Pending` / `Approved` / `Rejected`) to `profiles`;
- creates `courses` and `enrolments`;
- adds admin RPCs for approval and course management;
- marks existing accounts as approved and gives existing students a default verified enrolment so nobody is locked out;
- blocks unapproved students from creating/editing logbook entries in RLS.

## 2. How the flow works

1. Student registers at `register.html` → profile is created with `account_status = Pending`.
2. Student signs in → lands on `pending_approval.html` until an admin approves.
3. Admin opens `admin_dashboard.html` → **Student Verification** tab → Verify against official records, then Approve or Reject. The legacy **Registrations** tab still works for existing accounts.
4. Approved student lands on `my_enrolment.html`, picks a course, and submits an application.
5. Admin opens **Enrolments** tab → Verify or Reject (rejection requires a reason).
6. Only after both approvals can the student submit logbook entries. A default `GENERAL` course is created for legacy students.

## 3. Admin course management

`admin_dashboard.html` → **Courses** tab:
- add a course with code, name, department, duration, and description;
- activate/deactivate a course to control new applications.

## 4. Files

- `enrolment_schema.sql` — database migration (run once)
- `academic_schema.sql` — follow-up migration for the full Academic Management & Student Enrolment Module (see `ACADEMIC_SETUP.md`)
- `logbook_service.js` — approval/course/enrolment API
- `pending_approval.html` / `pending_approval.js` — waiting-for-approval screen
- `my_enrolment.html` / `my_enrolment.js` — student course application + verification status
- `admin_dashboard.html` / `admin.js` — admin approval, courses, and enrolment tabs
