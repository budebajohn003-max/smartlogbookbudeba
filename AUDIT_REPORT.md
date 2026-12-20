# Smart Logbook Management System — Audit, Fix & Test Report

Date: 2026-12-20

## 1. Scope and constraints

Full audit of the existing static frontend, Supabase SQL migrations, auth/session flow, role assignment, RLS policies, triggers, RPCs and route/security gates.

**No production database operation was executed.** No table was dropped, no student/logbook row was deleted, no role was reset, RLS was never disabled, and no secret was exposed. All database changes are delivered as an additive, reversible SQL file for the operator to run in a backed-up staging database first.

## 2. Architecture confirmed

- Static multi-page frontend: HTML + vanilla ES modules; Supabase JS v2 anon client from CDN; no custom backend server.
- Supabase Postgres holds tables, RLS policies, triggers and `SECURITY DEFINER` RPCs.
- Supabase Auth email/password; `auth.js` handles login/registration; `logbook_service.js` resolves the profile and routes by role/status.
- Roles live in `profiles.role` (`student`, `supervisor`, `admin`; `developer` added by the fix). There is no `user_roles` table and no duplicate role table.
- Status layers are separate: account status, verification status, enrolment status, logbook status.
- Frontend uses only the public anon key. No service-role key appears in browser-loaded code. `seed_users.mjs` reads it from `SUPABASE_SERVICE_ROLE_KEY` environment variable only.

## 3. Problems found (audit findings)

| # | Severity | Problem |
|---|---|---|
| 1 | Critical | Auto-verification matched only self-supplied regno + full name; official email was never checked. Anyone knowing another student's regno/name could be auto-approved. |
| 2 | Critical | `academic_schema.sql` backfilled `student_records` from unverified self-registered profiles, poisoning the "official" roster. |
| 3 | Critical | Unmatched/ambiguous registrations were auto-rejected instead of going to manual admin review. |
| 4 | High | Base schema originally allowed `profiles_insert_own` / `profiles_update_own` (role/status self-escalation surface). |
| 5 | High | `verification_actions_action_check` omitted `SetPending`, which `student_verification_migration.sql` emits, so account resets could fail. |
| 6 | High | `app_meta` had no RLS; migration guard keys were client-reachable. |
| 7 | High | `logbook_entries.enrolment_id` / `course_id` were client-writable without ownership checks. |
| 8 | High | `lookup_student_record()` was granted to `anon`, allowing roster enumeration. |
| 9 | Medium | `submit_enrolment()` checked only `account_status`, ignoring verification status. |
| 10 | Medium | `admin_reactivate_student()` could reactivate a still-unverified/rejected student. |
| 11 | Medium | `notifications_update_own` allowed students to edit title/message/type, not just `is_read`. |
| 12 | Medium | `add_logbook_page.html`, `my_logbooks.html`, `my_status.html`, `student_report.js` checked role but not `hasStudentAccess()`. |
| 13 | Medium | `registerUser()` hard-blocked unmatched signups, contradicting manual-review requirement. |
| 14 | Medium | Supervisor/staff access is global: no supervisor–student assignment table exists. |
| 15 | Low | Multiple RPCs/helpers redefined across migrations; partial application causes semantic drift. |
| 16 | Low | Stale duplicate files: space-named redirect pages, `dashboard.js`, `reports.js`, `text.TXT`. |
| 17 | Low | Upload limit messaging said 5 MB while `cloudinary.js` enforced 10 MB. |

## 4. Files modified (frontend)

| File | Change |
|---|---|
| `logbook_service.js` | Removed client-side signup block; verification is DB-trigger driven. Login fallback now fails closed (`Pending`/`Pending`) when the profile is missing. |
| `auth.js` | Registration message now describes exact-match auto-verification and manual review otherwise. |
| `register.html` | Static copy aligned with the automated + manual-review flow and exact name/regno/email requirement. |
| `add_logbook_page.html` | Added `hasStudentAccess()` gate and import. |
| `my_logbooks.html` | Added `hasStudentAccess()` gate and import. |
| `my_status.html` | Added `hasStudentAccess()` gate and import. |
| `student_report.js` | Added `hasStudentAccess()` gate and import. |
| `cloudinary.js` | Aligned enforced upload limit to 5 MB (matching UI copy). |

## 5. Database changes delivered (not executed here)

All in `security_hardening_audit_fixes.sql`, placed **after** the full existing migration chain:

- Added `developer` to `user_role` and `Active` to `account_status` (additive enum values).
- Replaced `verification_actions_action_check` with a constraint that allows every action the migration chain emits, including `SetPending`, `AutoVerify`, `AutoReject`, `ManualReview`, `SecurityHardening`.
- One-time remediation: previous unhandled `AutoReject` accounts are moved back to `Pending` with a `SecurityHardening` audit record; no account is deleted.
- Rewrote `auto_verify_student_registration()`:
  - auto-verifies only on a **unique exact match** of registration number + normalized full name + **official email** + active roster row;
  - no match, duplicate or ambiguous data stays `Pending` with `ManualReview` audit + warning notification;
  - never auto-approves or auto-rejects unmatched students;
  - still never overrides a suspended account.
- Revoked `auto_verify_student_registration` from `public`/`anon`/`authenticated` (trigger-only via SECURITY DEFINER).
- Revoked `lookup_student_record` from `anon`; kept for authenticated admins.
- Dropped self-insert/self-update profile policies; re-asserted admin-only update; added `prevent_self_privilege_change` trigger blocking self role/status/verification changes.
- Added guarded unique index on normalized `profiles.registration_number` (skipped with a notice if duplicates already exist — no records deleted).
- Updated `is_approved_registration()`, `is_approved_student()`, `can_submit_logbook()` to accept `Active` and `Approved`.
- Added `is_academic_manager()` (`admin` + `developer`) and re-pointed academic write policies/RPCs to it. Verification/account RPCs remain admin-only.
- Added `protect_notification_content` trigger so students can only flip `is_read`.
- Enabled RLS on `app_meta` with an admin-only policy.
- Added ownership checks to logbook insert/update policies for `enrolment_id` and `course_id`.
- Rewrote `submit_enrolment()` to require verified + active account.
- Rewrote `admin_set_account_status()` with self-guard, verification guard, `SetPending` audit, `Active` support and notifications.
- Rewrote `admin_reactivate_student()` to require prior verification and block self-reactivation.
- Re-asserted grants so privileged RPCs are never executable by `anon`.

## 6. Security improvements

- Impersonation path closed: email is now part of the exact-match requirement.
- Unmatched/ambiguous registrations are no longer silently rejected; they are held for administrator review.
- No client can call the auto-verify or privileged admin RPCs; enforcement is in triggers/RLS/SECURITY DEFINER functions.
- Self role/status escalation blocked at both RLS and trigger level.
- Cross-student academic record attachment blocked at RLS level.
- Notification content is immutable to students.
- Official roster lookup and migration guard keys are no longer public.
- Students are gated consistently across all student pages in the UI (defence in depth; server-side gates were already present).

## 7. Tests performed

### Static / local (performed here)
| Test | Result |
|---|---|
| `node --check` on `auth.js`, `logbook_service.js`, `admin.js`, `pending_approval.js`, `my_academic.js`, `review.js`, `supervisor_dashboard.js`, `student_dashboard.js`, `student_report.js`, `cloudinary.js` | PASS |
| Frontend references to `service_role` / `SUPABASE_SERVICE_ROLE_KEY` | PASS — none in browser-loaded files |
| HTML local script/link target resolution | PASS — all resolve |
| JS-called RPC/table names vs SQL definitions | PASS — all present |
| Migration `begin;` / `commit;` balance | PASS — one pair |
| Git diff review of all edited frontend files | PASS |

### Live database / browser (NOT performed here)
No Supabase instance, `psql`, Supabase CLI or Docker is available in this environment. The 12 required scenarios are documented with exact SQL/APP steps in `SECURITY_TEST_PLAN.md` and must be executed by an authorized operator in a backed-up staging database.

| Scenario | Status |
|---|---|
| 1. New registration (exact match) | Prepared — live run pending |
| 2. Duplicate regno | Prepared — live run pending |
| 3. Invalid info / no match | Prepared — live run pending |
| 4. Valid verification (email mismatch guard) | Prepared — live run pending |
| 5. Admin approval | Prepared — live run pending |
| 6. Admin rejection | Prepared — live run pending |
| 7. Supervisor login / review | Prepared — live run pending |
| 8. Student login | Prepared — live run pending |
| 9. Unauthorized dashboard access | Prepared — live run pending |
| 10. Student role-change attempt | Prepared — live run pending |
| 11. Cross-student logbook access | Prepared — live run pending |
| 12. RLS enforcement | Prepared — live run pending |

No live test failed because none were executed. This is stated explicitly rather than claiming a pass.

## 8. Remaining issues / limitations

1. **Supervisor assignment model absent.** Supervisors currently see all enrolments/logbooks. Assigning supervisors to specific students/programmes requires a new mapping table and policy changes; deliberately not added because it would be a structural change beyond the additive-only constraint.
2. **`academic_schema.sql` self-report backfill** is still present in the historical migration. Running that file again after signups could re-seed official records from profiles. The hardening migration does not remove it (no destructive edits). Operators must not re-run `academic_schema.sql` on a live database; seed official records via the admin UI/RLS instead.
3. **Enum values cannot be safely removed** with a generic SQL command; reverting `developer`/`Active` requires a maintenance window.
4. **Partial migration application risk** remains because several RPCs are redefined across files. Always apply the full chain in the documented order.
5. **Legacy/stale files** (`dashboard.js`, `reports.js`, space-named redirect pages, `text.TXT`) were left in place because deleting them is destructive and outside the additive-only scope.
6. **Untracked artifacts** `seed_users.mjs` and `text.TXT` were present before this work. `seed_users.mjs` is a legitimate env-based admin seeding script; `text.TXT` is empty. They have not been committed.
7. **Official roster email must be populated.** Auto-verification now requires an exact email match; if `student_records.email` is null or stale, those students are held for manual review by design. Seed/correct official emails through the admin-managed RLS path before expecting automatic approvals.
8. **Backup + authorization still required** before running the SQL file in any real environment.

## 9. Deployment note

Frontend fixes and the SQL file were committed as `1a90203` and pushed to `origin/main`; GitHub Pages serves the updated frontend. The database fixes are **not applied** — they exist only as `security_hardening_audit_fixes.sql`. Do not apply them to production until: (a) a backup exists, (b) the full migration has been applied and the 12 scenarios have passed in staging, and (c) deployment is explicitly authorized.
