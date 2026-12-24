import { supabase } from './supabase_client.js';
import { uploadLogbookPhoto } from './cloudinary.js';

export function normalizeRole(role) {
  return role ? String(role).trim().toLowerCase() : 'student';
}

export function getHomePageForRole(role) {
  const normalized = normalizeRole(role);
  if (normalized === 'admin') return 'admin.html';
  if (normalized === 'supervisor') return 'supervisor.html?view=dashboard';
  return 'student.html?view=dashboard';
}

export function normalizeVerificationStatus(status) {
  const value = String(status || 'Pending').trim().toLowerCase();
  if (value === 'verified' || value === 'approved') return 'Approved';
  if (value === 'rejected') return 'Rejected';
  return 'Pending';
}

export function normalizeAccountStatus(status) {
  const value = String(status || 'Pending').trim().toLowerCase();
  if (value === 'approved' || value === 'active') return 'Active';
  if (value === 'suspended') return 'Suspended';
  if (value === 'rejected') return 'Rejected';
  return 'Pending';
}

// True only when the student is verified and the account is active/approved (not suspended/rejected/pending).
export function hasStudentAccess(user) {
  if (!user || normalizeRole(user.role) !== 'student') return false;
  const account = normalizeAccountStatus(user.status);
  const verification = normalizeVerificationStatus(user.verificationStatus);
  return (account === 'Active' || account === 'Approved') && verification === 'Approved';
}

// Pending (not suspended) students may sign in and view their own status/profile,
// but cannot perform protected academic actions (e.g. submit logbooks).
export function canStudentViewPortal(user) {
  if (!user || normalizeRole(user.role) !== 'student') return false;
  const account = normalizeAccountStatus(user.status);
  return account !== 'Suspended';
}

// Role, verification and approval aware landing page.
export function getLandingPage(user) {
  if (!user) return 'index.html';
  const role = normalizeRole(user.role);
  if (role === 'admin') return 'admin.html';
  if (role === 'supervisor') return 'supervisor.html?view=dashboard';
  // Role checked before student verification logic.
  // Pending (non-suspended) students can view their dashboard; suspended students see access status page.
  const account = normalizeAccountStatus(user.status);
  if (account === 'Suspended') return 'student.html?view=pending';
  return 'student.html?view=dashboard';
}

// Resolves the final destination (including student enrolment state) before
// navigating, so login does not bounce through an intermediate dashboard.
export async function resolveLandingPage(user) {
  if (!user) return 'index.html';
  const role = normalizeRole(user.role);
  if (role === 'admin') return 'admin.html';
  if (role === 'supervisor') return 'supervisor.html?view=dashboard';
  if (role !== 'student') return 'student.html?view=dashboard';
  if (!canStudentViewPortal(user)) return 'student.html?view=pending';
  if (!hasStudentAccess(user)) return 'student.html?view=dashboard';

  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token || '';
  const cached = readCache(user.id, token);
  if (cached?.landingPage) return cached.landingPage;

  let target = 'student.html?view=dashboard';
  try {
    const academic = await getMyStudentEnrolments(user.id);
    const approved = academic.some((item) => item.isCurrent && item.status === 'Approved');
    target = !academic.length || !approved ? 'student.html?view=academic' : 'student.html?view=dashboard';
  } catch (error) {
    console.info('Academic enrolment module not available while resolving landing page.', error);
    try {
      const enrolments = await getMyEnrolments(user.id);
      if (!enrolments.some((item) => item.status === 'Approved')) target = 'student.html?view=enrolment';
    } catch (fallbackError) {
      console.error('Unable to check enrolment while resolving landing page:', fallbackError);
    }
  }
  writeCache(user.id, token, { landingPage: target });
  return target;
}

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

export function formatDate(value) {
  if (!value) return '—';
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function getInitials(name) {
  const parts = String(name || 'User').trim().split(/\s+/).filter(Boolean);
  const initials = parts.slice(0, 2).map((part) => part[0]?.toUpperCase() || '').join('');
  return initials || 'U';
}

function profileFromRow(row) {
  if (!row) return null;
  // Preserve explicit verification status; only fall back when it is missing.
  const verificationStatus = normalizeVerificationStatus(
    row.verification_status ?? (row.verified_at ? 'Verified' : 'Pending')
  );
  // Account status is independent from verification. Do not guess "Approved" from verification.
  const rawAccount = row.account_status ?? 'Pending';
  return {
    id: row.id,
    fullname: row.full_name || row.email || 'User',
    regno: row.registration_number || '',
    email: row.email || '',
    role: normalizeRole(row.role),
    status: normalizeAccountStatus(rawAccount),
    accountStatus: normalizeAccountStatus(rawAccount),
    statusNote: row.account_status_note || '',
    verificationStatus,
    verificationReason: row.verification_reason || row.verification_note || '',
    verificationRequestedAt: row.verification_requested_at || null,
    verifiedAt: row.verified_at || null,
    verifiedBy: row.verified_by || null,
    verificationNote: row.verification_note || '',
    suspendedAt: row.suspended_at || null,
    suspendedBy: row.suspended_by || null,
    suspendedReason: row.suspended_reason || '',
    verifiedProgrammeId: row.verified_programme_id || null,
    verifiedAcademicYearId: row.verified_academic_year_id || null,
    verifiedLevelId: row.verified_level_id || null,
    programmeCode: row.academic_programmes?.code || '',
    programmeName: row.academic_programmes?.name || '',
    academicYear: row.academic_years?.label || '',
    levelCode: row.academic_levels?.code || '',
    levelName: row.academic_levels?.name || '',
    createdAt: row.created_at || null,
  };
}

function entryFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    studentName: row.profiles?.full_name || row.student_name || 'Student',
    studentEmail: row.profiles?.email || '',
    date: row.entry_date,
    location: row.location,
    activities: row.activities,
    problem: row.problem,
    solution: row.solution,
    photo_name: row.photo_name,
    photo_url: row.photo_url,
    cloudinary_public_id: row.cloudinary_public_id,
    status: row.status,
    reviewer_comment: row.reviewer_comment,
    reviewed_at: row.reviewed_at,
    created_at: row.created_at,
  };
}

export async function ensureSeedData() {
  // Data now belongs to Supabase. Sample browser data is intentionally not seeded.
  return { data: null, error: null };
}

// Short-lived session-scoped caches avoid repeating auth + profile round-trips
// on every page navigation. Server-side RLS and protected RPCs remain authoritative.
const CACHE_KEY = 'smartlogbook:session-cache';
const CACHE_TTL_MS = 20000;
let memoryCache = null;

function readCache(userId, token) {
  if (memoryCache && memoryCache.userId === userId && memoryCache.token === token && memoryCache.expiresAt > Date.now()) {
    return memoryCache;
  }
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.userId === userId && parsed?.token === token && parsed.expiresAt > Date.now()) {
      memoryCache = parsed;
      return parsed;
    }
  } catch (_) { /* sessionStorage unavailable or invalid */ }
  return null;
}

function writeCache(userId, token, payload) {
  const entry = { ...(readCache(userId, token) || {}), userId, token, expiresAt: Date.now() + CACHE_TTL_MS, ...payload };
  memoryCache = entry;
  try { sessionStorage.setItem(CACHE_KEY, JSON.stringify(entry)); } catch (_) { /* ignore */ }
}

export function clearUserCache() {
  memoryCache = null;
  try { sessionStorage.removeItem(CACHE_KEY); } catch (_) { /* ignore */ }
}

async function fetchProfileRow(userId) {
  const fullSelect = 'id, full_name, registration_number, email, role, account_status, account_status_note, verification_status, verification_reason, verification_requested_at, verified_by, verified_at, verification_note, suspended_at, suspended_by, suspended_reason, verified_programme_id, verified_academic_year_id, verified_level_id, academic_programmes!profiles_verified_programme_id_fkey(code, name), academic_years!profiles_verified_academic_year_id_fkey(label), academic_levels!profiles_verified_level_id_fkey(code, name), created_at';
  let { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select(fullSelect)
    .eq('id', userId)
    .maybeSingle();
  if (profileError) {
    // Compatibility with older schema versions.
    const fallback = await supabase
      .from('profiles')
      .select('id, full_name, registration_number, email, role, account_status, account_status_note, verification_status, verification_reason, verification_requested_at, verified_by, verified_at, verification_note, verified_programme_id, verified_academic_year_id, verified_level_id, created_at')
      .eq('id', userId)
      .maybeSingle();
    profile = fallback.data;
    profileError = fallback.error;
  }
  if (profileError) {
    const fallback = await supabase
      .from('profiles')
      .select('id, full_name, registration_number, email, role, created_at')
      .eq('id', userId)
      .maybeSingle();
    profile = fallback.data;
    profileError = fallback.error;
  }
  if (profileError) {
    console.error('Unable to load profile:', profileError.message);
  }
  return profile;
}

// verify: true validates the token with the auth server and bypasses the cache
// (used for login and protected writes). Normal navigation uses the local session.
export async function getCurrentUser({ verify = false } = {}) {
  let user;
  let token;
  if (verify) {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data?.user) { clearUserCache(); return null; }
    user = data.user;
    token = (await supabase.auth.getSession()).data?.session?.access_token || '';
  } else {
    const { data, error } = await supabase.auth.getSession();
    if (error || !data?.session?.user) { clearUserCache(); return null; }
    user = data.session.user;
    token = data.session.access_token || '';
  }

  const cached = verify ? null : readCache(user.id, token);
  if (cached?.currentUser) return cached.currentUser;

  const profile = await fetchProfileRow(user.id);
  const currentUser = profile ? profileFromRow(profile) : {
    // Fallback when a profile row is missing; fail closed (no privileged access).
    id: user.id,
    fullname: user.user_metadata?.full_name || user.email || 'User',
    regno: user.user_metadata?.registration_number || '',
    email: user.email || '',
    role: 'student',
    status: 'Pending',
    accountStatus: 'Pending',
    statusNote: '',
    verificationStatus: 'Pending',
    verificationReason: '',
    verificationRequestedAt: null,
    verifiedAt: null,
    verifiedBy: null,
    verificationNote: '',
    suspendedAt: null,
    suspendedBy: null,
    suspendedReason: '',
    verifiedProgrammeId: null,
    verifiedAcademicYearId: null,
    verifiedLevelId: null,
    programmeCode: '',
    programmeName: '',
    academicYear: '',
    levelCode: '',
    levelName: '',
    createdAt: user.created_at || null,
  };
  writeCache(user.id, token, { currentUser });
  return currentUser;
}

function humanizeAuthError(error, fallback) {
  const message = String(error?.message || '').trim();
  const lower = message.toLowerCase();
  if (!message) return fallback;
  if (lower.includes('invalid login credentials')) return 'Incorrect email or password.';
  if (lower.includes('email not confirmed')) return 'Your email is not confirmed yet. Check your inbox (and spam folder) for the confirmation link, then try again.';
  if (lower.includes('already registered') || lower.includes('already been registered')) return 'An account with this email already exists. Try signing in instead.';
  if (lower.includes('password should be at least')) return 'Password must be at least 6 characters.';
  if (lower.includes('rate limit') || lower.includes('too many requests')) return 'Too many attempts. Please wait a moment and try again.';
  if (lower.includes('network') || lower.includes('fetch')) return 'Unable to connect. Please check your internet connection and try again.';
  return message;
}

export async function registerUser({ fullname, regno, email, password }) {
  if (!fullname || !regno || !email || !password) {
    return { data: null, error: 'All fields are required.' };
  }
  const cleanEmail = email.trim().toLowerCase();
  // Verification is decided by the database signup trigger, never by the client.
  // Exact official-record match (regno + name + email) auto-verifies; no match,
  // duplicate or ambiguous data stays Pending for administrator manual review.
  const { data, error } = await supabase.auth.signUp({
    email: cleanEmail,
    password,
    options: { data: { full_name: fullname.trim(), registration_number: regno.trim() } },
  });
  if (error) return { data: null, error: humanizeAuthError(error, 'Unable to create account. Please try again.') };

  // Supabase may return an obfuscated "success" for an existing email when user
  // enumeration protection is enabled (identities empty). Treat as already-registered.
  if (data?.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    return { data: null, error: 'An account with this email already exists. Try signing in or use email confirmation if needed.' };
  }

  const sessionExists = Boolean(data?.session);
  return {
    data: {
      user: data.user,
      session: data.session,
      confirmationRequired: !sessionExists,
      email: cleanEmail,
    },
    error: null,
  };
}

export async function resendSignupConfirmation(email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) return { error: 'Enter your email address first.' };
  const { error } = await supabase.auth.resend({ type: 'signup', email: cleanEmail });
  if (error) return { error: humanizeAuthError(error, 'Unable to resend confirmation email.') };
  return { error: null };
}

export async function loginUser({ email, password }) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error) return { data: null, error: humanizeAuthError(error, 'Unable to sign in. Please try again.') };

  // signInWithPassword already validated the credentials with the auth server,
  // so avoid a redundant getUser() round-trip before navigating.
  clearUserCache();
  const profile = await getCurrentUser();
  if (profile) return { data: profile, error: null };

  // Fallback when a profile row is missing; fail closed (no privileged access).
  return {
    data: {
      id: data.user.id,
      fullname: data.user.user_metadata?.full_name || data.user.email || 'User',
      regno: data.user.user_metadata?.registration_number || '',
      email: data.user.email || '',
      role: 'student',
      status: 'Pending',
      accountStatus: 'Pending',
      statusNote: '',
      verificationStatus: 'Pending',
      verificationReason: '',
      createdAt: data.user.created_at || null,
    },
    error: null,
  };
}

export async function logoutUser() {
  clearUserCache();
  return supabase.auth.signOut();
}

export async function createLogbookEntry(entry, photoFile = null) {
  const currentUser = await getCurrentUser({ verify: true });
  if (!currentUser) return { data: null, error: 'Please sign in to submit a logbook.' };
  if (currentUser.role !== 'student') {
    return { data: null, error: 'Only student accounts can create logbook entries.' };
  }
  if (!hasStudentAccess(currentUser)) {
    return { data: null, error: 'Your account is not verified and approved yet. You cannot submit logbooks.' };
  }
  const gate = await canSubmitLogbook();
  if (!gate.error && !gate.allowed) {
    return { data: null, error: 'Your registration and academic enrolment must both be verified before you can submit logbooks.' };
  }
  if (gate.error) {
    const enrolments = await getMyEnrolments(currentUser.id);
    if (!enrolments.some((item) => item.status === 'Approved')) {
      return { data: null, error: 'You need an administrator-approved course enrolment before submitting logbooks. Open My Enrolment first.' };
    }
  }
  if (!entry?.date || !entry?.activities?.trim()) {
    return { data: null, error: 'Date and activities are required.' };
  }

  // Attach the verified academic enrolment when the new module is deployed.
  let academicContext = {};
  if (!gate.error) {
    try {
      const academic = await getMyStudentEnrolments(currentUser.id);
      const current = academic.find((item) => item.isCurrent && item.status === 'Approved');
      if (current) {
        const assigned = await getEnrolmentCourses(current.id);
        academicContext = { enrolment_id: current.id, course_id: assigned[0]?.courseId || null };
      }
    } catch (error) {
      console.error('Unable to attach academic enrolment to logbook:', error);
    }
  }

  try {
    const photo = await uploadLogbookPhoto(photoFile);
    const { data, error } = await supabase
      .from('logbook_entries')
      .insert({
        user_id: currentUser.id,
        entry_date: entry.date,
        location: entry.location?.trim() || null,
        activities: entry.activities.trim(),
        problem: entry.problem?.trim() || null,
        solution: entry.solution?.trim() || null,
        photo_name: photo?.name || null,
        photo_url: photo?.url || null,
        cloudinary_public_id: photo?.publicId || null,
        ...academicContext,
      })
      .select('*, profiles!logbook_entries_user_id_fkey(full_name, email)')
      .single();
    if (error) return { data: null, error: error.message };
    return { data: entryFromRow(data), error: null };
  } catch (error) {
    return { data: null, error: error.message || 'Unable to create logbook entry.' };
  }
}

export async function getMyLogbooks(userId) {
  const { data, error } = await supabase
    .from('logbook_entries')
    .select('*, profiles!logbook_entries_user_id_fkey(full_name, email)')
    .eq('user_id', userId)
    .order('entry_date', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data || []).map(entryFromRow);
}

export async function getPendingLogbooks() {
  const { data, error } = await supabase
    .from('logbook_entries')
    .select('*, profiles!logbook_entries_user_id_fkey(full_name, email)')
    .eq('status', 'Pending')
    .order('entry_date', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data || []).map(entryFromRow);
}

export async function getLogbookById(id) {
  const { data, error } = await supabase
    .from('logbook_entries')
    .select('*, profiles!logbook_entries_user_id_fkey(full_name, email)')
    .eq('id', id)
    .single();
  if (error) throw new Error(error.message);
  return entryFromRow(data);
}

export async function reviewLogbook({ id, status, comment }) {
  const normalized = status === 'Approved' ? 'Approved' : status === 'Rejected' ? 'Rejected' : null;
  if (!normalized) return { data: null, error: 'Invalid review status.' };
  const { data, error } = await supabase.rpc('review_logbook', {
    entry_id: id,
    new_status: normalized,
    new_comment: comment?.trim() || null,
  });
  return { data, error: error?.message || null };
}

export async function fetchLogbookStats({ fromDate, toDate, userId = null } = {}) {
  let query = supabase
    .from('logbook_entries')
    .select('id, user_id, entry_date, activities, status, created_at');
  if (userId) query = query.eq('user_id', userId);
  if (fromDate) query = query.gte('entry_date', fromDate);
  if (toDate) query = query.lte('entry_date', toDate);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  const entries = data || [];

  const byStatus = entries.reduce((acc, item) => {
    const status = item.status || 'Pending';
    acc[status] = (acc[status] || 0) + 1;
    return acc;
  }, { Pending: 0, Approved: 0, Rejected: 0 });
  const monthlyMap = entries.reduce((acc, item) => {
    const month = String(item.entry_date || '').slice(0, 7);
    if (!month) return acc;
    acc[month] = (acc[month] || 0) + 1;
    return acc;
  }, {});
  return {
    total: entries.length,
    byStatus,
    monthlyData: Object.keys(monthlyMap).sort().map((month) => ({ month, count: monthlyMap[month] })),
    activityCount: entries.filter((item) => item.activities?.trim()).length,
    entries,
  };
}

export async function fetchRecentLogbooks(limit = 5, userId = null) {
  let query = supabase
    .from('logbook_entries')
    .select('*, profiles!logbook_entries_user_id_fkey(full_name, email)')
    .order('entry_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(limit);
  if (userId) query = query.eq('user_id', userId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data || []).map(entryFromRow);
}

export async function getAllLogbooks({ status = null, limit = 200 } = {}) {
  let query = supabase
    .from('logbook_entries')
    .select('*, profiles!logbook_entries_user_id_fkey(full_name, email)')
    .order('entry_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(limit);
  if (status) query = query.eq('status', status);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data || []).map(entryFromRow);
}

export async function getProfiles() {
  const fullSelect = 'id, full_name, registration_number, email, role, account_status, account_status_note, verification_status, verification_reason, verification_requested_at, verified_by, verified_at, verification_note, suspended_at, suspended_by, suspended_reason, verified_programme_id, verified_academic_year_id, verified_level_id, academic_programmes!profiles_verified_programme_id_fkey(code, name), academic_years!profiles_verified_academic_year_id_fkey(label), academic_levels!profiles_verified_level_id_fkey(code, name), created_at';
  let { data, error } = await supabase
    .from('profiles')
    .select(fullSelect)
    .order('created_at', { ascending: false });
  if (error) {
    const fallback = await supabase
      .from('profiles')
      .select('id, full_name, registration_number, email, role, account_status, account_status_note, verification_status, verification_reason, verification_requested_at, verified_by, verified_at, verification_note, verified_programme_id, verified_academic_year_id, verified_level_id, created_at')
      .order('created_at', { ascending: false });
    data = fallback.data;
    error = fallback.error;
  }
  if (error) {
    const fallback = await supabase
      .from('profiles')
      .select('id, full_name, registration_number, email, role, created_at')
      .order('created_at', { ascending: false });
    data = fallback.data;
    error = fallback.error;
  }
  if (error) throw new Error(error.message);
  return (data || []).map(profileFromRow);
}


// ---------------------------------------------------------------------------
// Courses & enrolments
// ---------------------------------------------------------------------------
function courseFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    code: row.code || '',
    name: row.name || '',
    department: row.department || '',
    description: row.description || '',
    durationMonths: row.duration_months ?? null,
    isActive: Boolean(row.is_active),
    createdAt: row.created_at || null,
  };
}

function enrolmentFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    studentId: row.student_id,
    courseId: row.course_id,
    courseCode: row.courses?.code || '',
    courseName: row.courses?.name || 'Unknown course',
    department: row.courses?.department || '',
    status: row.status || 'Pending',
    reviewerComment: row.reviewer_comment || '',
    verifiedAt: row.verified_at || null,
    createdAt: row.created_at || null,
    studentName: row.profiles?.full_name || '',
    studentEmail: row.profiles?.email || '',
    studentRegno: row.profiles?.registration_number || '',
  };
}

export async function getCourses({ activeOnly = false } = {}) {
  let query = supabase
    .from('courses')
    .select('id, code, name, department, description, duration_months, is_active, created_at')
    .order('code', { ascending: true });
  if (activeOnly) query = query.eq('is_active', true);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data || []).map(courseFromRow);
}

export async function getMyEnrolments(userId) {
  const { data, error } = await supabase
    .from('enrolments')
    .select('id, student_id, course_id, status, reviewer_comment, verified_at, created_at, courses(code, name, department)')
    .eq('student_id', userId)
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data || []).map(enrolmentFromRow);
}

export async function getAllEnrolments() {
  const { data, error } = await supabase
    .from('enrolments')
    .select('id, student_id, course_id, status, reviewer_comment, verified_at, created_at, courses(code, name, department), profiles!enrolments_student_id_fkey(full_name, email, registration_number)')
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data || []).map(enrolmentFromRow);
}

export async function submitEnrolment(courseId) {
  if (!courseId) return { data: null, error: 'Choose a course first.' };
  const { data, error } = await supabase.rpc('submit_enrolment', { p_course_id: courseId });
  return { data: data ? enrolmentFromRow(data) : null, error: error?.message || null };
}

export async function adminSetAccountStatus({ userId, status, note }) {
  const normalized = String(status || '').trim();
  if (!['Pending', 'Approved', 'Rejected', 'Suspended'].includes(normalized)) {
    return { data: null, error: 'Invalid approval status.' };
  }
  const { data, error } = await supabase.rpc('admin_set_account_status', {
    target_user: userId,
    new_status: normalized,
    new_note: note?.trim() || null,
  });
  return { data: data ? profileFromRow(data) : null, error: error?.message || null };
}

export async function adminCreateCourse({ code, name, department, description, durationMonths }) {
  const { data, error } = await supabase.rpc('admin_create_course', {
    p_code: code?.trim() || '',
    p_name: name?.trim() || '',
    p_department: department?.trim() || null,
    p_description: description?.trim() || null,
    p_duration_months: durationMonths ? Number(durationMonths) : null,
  });
  return { data: data ? courseFromRow(data) : null, error: error?.message || null };
}

export async function adminUpdateCourse({ id, code, name, department, description, durationMonths, isActive }) {
  const { data, error } = await supabase.rpc('admin_update_course', {
    p_id: id,
    p_code: code?.trim() || '',
    p_name: name?.trim() || '',
    p_department: department?.trim() || null,
    p_description: description?.trim() || null,
    p_duration_months: durationMonths ? Number(durationMonths) : null,
    p_is_active: isActive !== false,
  });
  return { data: data ? courseFromRow(data) : null, error: error?.message || null };
}

export async function adminReviewEnrolment({ id, status, comment }) {
  const normalized = String(status || '').trim();
  if (!['Approved', 'Rejected'].includes(normalized)) {
    return { data: null, error: 'Invalid verification status.' };
  }
  const { data, error } = await supabase.rpc('admin_review_enrolment', {
    p_enrolment_id: id,
    new_status: normalized,
    new_comment: comment?.trim() || null,
  });
  return { data: data ? enrolmentFromRow(data) : null, error: error?.message || null };
}


// ---------------------------------------------------------------------------
// Academic management, official student records and enrolments
// ---------------------------------------------------------------------------
function programmeFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    code: row.code || '',
    name: row.name || '',
    department: row.department || '',
    description: row.description || '',
    isActive: Boolean(row.is_active),
    createdAt: row.created_at || null,
  };
}

function academicYearFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    label: row.label || '',
    startDate: row.start_date || null,
    endDate: row.end_date || null,
    isActive: Boolean(row.is_active),
  };
}

function academicLevelFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    code: row.code || '',
    name: row.name || '',
    sortOrder: Number(row.sort_order || 0),
    isActive: Boolean(row.is_active),
  };
}

function studentRecordFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    regno: row.registration_number || '',
    fullname: row.full_name || '',
    programmeId: row.programme_id || null,
    programmeCode: row.academic_programmes?.code || '',
    programmeName: row.academic_programmes?.name || '',
    intakeYear: row.intake_year || '',
    email: row.email || '',
    isActive: Boolean(row.is_active),
  };
}

function studentEnrolmentFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    studentId: row.student_id,
    programmeId: row.programme_id || null,
    academicYearId: row.academic_year_id || null,
    levelId: row.level_id || null,
    programmeCode: row.academic_programmes?.code || '',
    programmeName: row.academic_programmes?.name || 'Unknown programme',
    academicYear: row.academic_years?.label || '',
    levelCode: row.academic_levels?.code || '',
    levelName: row.academic_levels?.name || '',
    status: row.status || 'Pending',
    reviewerComment: row.reviewer_comment || '',
    verifiedAt: row.verified_at || null,
    isCurrent: Boolean(row.is_current),
    createdAt: row.created_at || null,
    studentName: row.profiles?.full_name || '',
    studentEmail: row.profiles?.email || '',
    studentRegno: row.profiles?.registration_number || '',
  };
}

function enrolmentCourseFromRow(row) {
  if (!row) return null;
  return {
    enrolmentId: row.enrolment_id,
    courseId: row.course_id,
    code: row.courses?.code || '',
    name: row.courses?.name || 'Unknown course',
    department: row.courses?.department || '',
    assignedAt: row.assigned_at || null,
  };
}

export async function getAcademicProgrammes({ activeOnly = false } = {}) {
  let query = supabase
    .from('academic_programmes')
    .select('id, code, name, department, description, is_active, created_at')
    .order('code', { ascending: true });
  if (activeOnly) query = query.eq('is_active', true);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data || []).map(programmeFromRow);
}

export async function getAcademicYears({ activeOnly = false } = {}) {
  let query = supabase
    .from('academic_years')
    .select('id, label, start_date, end_date, is_active')
    .order('label', { ascending: false });
  if (activeOnly) query = query.eq('is_active', true);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data || []).map(academicYearFromRow);
}

export async function getAcademicLevels({ activeOnly = false } = {}) {
  let query = supabase
    .from('academic_levels')
    .select('id, code, name, sort_order, is_active')
    .order('sort_order', { ascending: true });
  if (activeOnly) query = query.eq('is_active', true);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data || []).map(academicLevelFromRow);
}

export async function getStudentRecords({ search = '' } = {}) {
  const term = String(search || '').trim().replace(/[%,()]/g, ' ');
  let query = supabase
    .from('student_records')
    .select('id, registration_number, full_name, programme_id, intake_year, email, is_active, created_at, academic_programmes(code, name)')
    .order('registration_number', { ascending: true });
  if (term) query = query.or(`registration_number.ilike.%${term}%,full_name.ilike.%${term}%`);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data || []).map(studentRecordFromRow);
}

export async function getOfficialStudentRecord(regno) {
  if (!regno) return null;
  const { data, error } = await supabase
    .from('student_records')
    .select('id, registration_number, full_name, programme_id, intake_year, email, is_active, academic_programmes(code, name)')
    .eq('registration_number', regno.trim())
    .limit(1);
  if (error) throw new Error(error.message);
  return data?.length ? studentRecordFromRow(data[0]) : null;
}

const STUDENT_ENROLMENT_SELECT = 'id, student_id, programme_id, academic_year_id, level_id, status, reviewer_comment, verified_by, verified_at, is_current, created_at, academic_programmes(code, name), academic_years(label), academic_levels(code, name), profiles!student_enrolments_student_id_fkey(full_name, email, registration_number)';

export async function getStudentEnrolments({ studentId = null } = {}) {
  let query = supabase
    .from('student_enrolments')
    .select(STUDENT_ENROLMENT_SELECT)
    .order('created_at', { ascending: false });
  if (studentId) query = query.eq('student_id', studentId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data || []).map(studentEnrolmentFromRow);
}

export async function getMyStudentEnrolments(userId) {
  return getStudentEnrolments({ studentId: userId });
}

export async function getAllStudentEnrolments() {
  return getStudentEnrolments({});
}

export async function getEnrolmentCourses(enrolmentId) {
  if (!enrolmentId) return [];
  const { data, error } = await supabase
    .from('enrolment_courses')
    .select('enrolment_id, course_id, assigned_at, courses(code, name, department)')
    .eq('enrolment_id', enrolmentId)
    .order('assigned_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data || []).map(enrolmentCourseFromRow);
}

export async function getProgrammeCourses(programmeId) {
  if (!programmeId) return [];
  const { data, error } = await supabase
    .from('programme_courses')
    .select('programme_id, course_id, is_core, created_at, courses(code, name, department)')
    .eq('programme_id', programmeId);
  if (error) throw new Error(error.message);
  return (data || []).map((row) => ({
    programmeId: row.programme_id,
    courseId: row.course_id,
    isCore: Boolean(row.is_core),
    code: row.courses?.code || '',
    name: row.courses?.name || '',
    department: row.courses?.department || '',
  }));
}

export async function canSubmitLogbook() {
  const { data, error } = await supabase.rpc('can_submit_logbook');
  return { allowed: Boolean(data), error: error?.message || null };
}

export async function lookupStudentRecord({ regno, fullname }) {
  const { data, error } = await supabase.rpc('lookup_student_record', {
    p_regno: regno?.trim() || '',
    p_full_name: fullname?.trim() || '',
  });
  if (error) throw new Error(error.message);
  return (data || [])[0] || { found: false, registration_number: null, full_name: null, programme_name: null };
}

// Admin writes for academic reference data are protected by RLS admin policies.
export async function adminCreateProgramme({ code, name, department, description }) {
  const { data, error } = await supabase
    .from('academic_programmes')
    .insert({
      code: code?.trim().toUpperCase() || '',
      name: name?.trim() || '',
      department: department?.trim() || null,
      description: description?.trim() || null,
    })
    .select('id, code, name, department, description, is_active, created_at')
    .single();
  return { data: data ? programmeFromRow(data) : null, error: error?.message || null };
}

export async function adminSetProgrammeActive({ id, isActive }) {
  const { data, error } = await supabase
    .from('academic_programmes')
    .update({ is_active: Boolean(isActive) })
    .eq('id', id)
    .select('id, code, name, department, description, is_active, created_at')
    .single();
  return { data: data ? programmeFromRow(data) : null, error: error?.message || null };
}

export async function adminCreateAcademicYear({ label, startDate, endDate }) {
  const { data, error } = await supabase
    .from('academic_years')
    .insert({ label: label?.trim() || '', start_date: startDate || null, end_date: endDate || null })
    .select('id, label, start_date, end_date, is_active')
    .single();
  return { data: data ? academicYearFromRow(data) : null, error: error?.message || null };
}

export async function adminSetAcademicYearActive({ id, isActive }) {
  const { data, error } = await supabase
    .from('academic_years')
    .update({ is_active: Boolean(isActive) })
    .eq('id', id)
    .select('id, label, start_date, end_date, is_active')
    .single();
  return { data: data ? academicYearFromRow(data) : null, error: error?.message || null };
}

export async function adminCreateAcademicLevel({ code, name, sortOrder }) {
  const { data, error } = await supabase
    .from('academic_levels')
    .insert({ code: code?.trim().toUpperCase() || '', name: name?.trim() || '', sort_order: Number(sortOrder || 0) })
    .select('id, code, name, sort_order, is_active')
    .single();
  return { data: data ? academicLevelFromRow(data) : null, error: error?.message || null };
}

export async function adminSetAcademicLevelActive({ id, isActive }) {
  const { data, error } = await supabase
    .from('academic_levels')
    .update({ is_active: Boolean(isActive) })
    .eq('id', id)
    .select('id, code, name, sort_order, is_active')
    .single();
  return { data: data ? academicLevelFromRow(data) : null, error: error?.message || null };
}

export async function adminAssignCourseToProgramme({ programmeId, courseId, isCore }) {
  const { error } = await supabase
    .from('programme_courses')
    .upsert({ programme_id: programmeId, course_id: courseId, is_core: Boolean(isCore) }, { onConflict: 'programme_id,course_id' });
  return { error: error?.message || null };
}

export async function adminRemoveCourseFromProgramme({ programmeId, courseId }) {
  const { error } = await supabase
    .from('programme_courses')
    .delete()
    .eq('programme_id', programmeId)
    .eq('course_id', courseId);
  return { error: error?.message || null };
}

export async function adminCreateStudentRecord({ regno, fullname, programmeId, intakeYear, email }) {
  const { data, error } = await supabase
    .from('student_records')
    .insert({
      registration_number: regno?.trim().toUpperCase() || '',
      full_name: fullname?.trim() || '',
      programme_id: programmeId || null,
      intake_year: intakeYear?.trim() || null,
      email: email?.trim().toLowerCase() || null,
    })
    .select('id, registration_number, full_name, programme_id, intake_year, email, is_active, created_at, academic_programmes(code, name)')
    .single();
  return { data: data ? studentRecordFromRow(data) : null, error: error?.message || null };
}

export async function adminSetStudentRecordActive({ id, isActive }) {
  const { data, error } = await supabase
    .from('student_records')
    .update({ is_active: Boolean(isActive) })
    .eq('id', id)
    .select('id, registration_number, full_name, programme_id, intake_year, email, is_active, created_at, academic_programmes(code, name)')
    .single();
  return { data: data ? studentRecordFromRow(data) : null, error: error?.message || null };
}

export async function adminCreateStudentEnrolment({ studentId, programmeId, academicYearId, levelId }) {
  const { data, error } = await supabase.rpc('create_student_enrolment', {
    p_student_id: studentId,
    p_programme_id: programmeId,
    p_academic_year_id: academicYearId,
    p_level_id: levelId,
  });
  return { data: data ? studentEnrolmentFromRow(data) : null, error: error?.message || null };
}

export async function adminSetStudentEnrolmentStatus({ id, status, comment }) {
  const normalized = String(status || '').trim();
  if (!['Approved', 'Rejected'].includes(normalized)) {
    return { data: null, error: 'Invalid enrolment status.' };
  }
  const { data, error } = await supabase.rpc('admin_set_enrolment_status', {
    p_enrolment_id: id,
    new_status: normalized,
    new_comment: comment?.trim() || null,
  });
  return { data: data ? studentEnrolmentFromRow(data) : null, error: error?.message || null };
}

export async function adminAssignCourseToEnrolment({ enrolmentId, courseId }) {
  const { data, error } = await supabase.rpc('admin_assign_course_to_enrolment', {
    p_enrolment_id: enrolmentId,
    p_course_id: courseId,
  });
  return { data: data ? enrolmentCourseFromRow(data) : null, error: error?.message || null };
}

export async function adminRemoveCourseFromEnrolment({ enrolmentId, courseId }) {
  const { error } = await supabase
    .from('enrolment_courses')
    .delete()
    .eq('enrolment_id', enrolmentId)
    .eq('course_id', courseId);
  return { error: error?.message || null };
}


// ---------------------------------------------------------------------------
// Student verification audit + admin decisions
// ---------------------------------------------------------------------------
function verificationActionFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    studentId: row.student_id,
    adminId: row.admin_id,
    adminName: row.profiles?.full_name || 'Administrator',
    action: row.action || '',
    reason: row.reason || '',
    previousStatus: row.previous_status || '',
    newStatus: row.new_status || '',
    metadata: row.metadata || {},
    createdAt: row.created_at || null,
  };
}

export async function getVerificationActions(studentId) {
  if (!studentId) return [];
  let { data, error } = await supabase
    .from('verification_actions')
    .select('id, student_id, admin_id, action, reason, previous_status, new_status, metadata, created_at, profiles!verification_actions_admin_id_fkey(full_name)')
    .eq('student_id', studentId)
    .order('created_at', { ascending: false });
  if (error) {
    // Compatibility before migration adds previous_status/new_status.
    const fallback = await supabase
      .from('verification_actions')
      .select('id, student_id, admin_id, action, reason, metadata, created_at, profiles!verification_actions_admin_id_fkey(full_name)')
      .eq('student_id', studentId)
      .order('created_at', { ascending: false });
    data = fallback.data;
    error = fallback.error;
  }
  if (error) throw new Error(error.message);
  return (data || []).map(verificationActionFromRow);
}

export async function adminVerifyStudent({ studentId, programmeId, academicYearId, levelId, reason }) {
  const { data, error } = await supabase.rpc('admin_verify_student', {
    p_student_id: studentId,
    p_programme_id: programmeId || null,
    p_academic_year_id: academicYearId || null,
    p_level_id: levelId || null,
    p_reason: reason?.trim() || null,
  });
  return { data: data ? profileFromRow(data) : null, error: error?.message || null };
}

export async function adminSetVerificationStatus({ studentId, status, reason }) {
  const normalized = String(status || '').trim();
  if (!['Pending', 'Rejected'].includes(normalized)) {
    return { data: null, error: 'Invalid verification status.' };
  }
  const { data, error } = await supabase.rpc('admin_set_verification_status', {
    p_student_id: studentId,
    p_status: normalized,
    p_reason: reason?.trim() || null,
  });
  return { data: data ? profileFromRow(data) : null, error: error?.message || null };
}

export async function adminReactivateStudent({ studentId, reason }) {
  const { data, error } = await supabase.rpc('admin_reactivate_student', {
    p_student_id: studentId,
    p_reason: reason?.trim() || null,
  });
  return { data: data ? profileFromRow(data) : null, error: error?.message || null };
}

export async function adminLogVerificationView({ studentId, action = 'ViewDetails' }) {
  const { error } = await supabase.rpc('admin_log_verification_view', {
    p_student_id: studentId,
    p_action: action,
  });
  return { error: error?.message || null };
}

// ---------------------------------------------------------------------------
// Notifications (student dashboard)
// ---------------------------------------------------------------------------
export async function getMyNotifications(userId, { limit = 20 } = {}) {
  if (!userId) return [];
  const { data, error } = await supabase
    .from('notifications')
    .select('id, user_id, title, message, type, is_read, metadata, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) {
    // Table may not exist before migration.
    console.warn('Notifications unavailable:', error.message);
    return [];
  }
  return (data || []).map((row) => ({
    id: row.id,
    userId: row.user_id,
    title: row.title || 'Notification',
    message: row.message || '',
    type: row.type || 'info',
    isRead: Boolean(row.is_read),
    metadata: row.metadata || {},
    createdAt: row.created_at || null,
  }));
}

export async function markMyNotificationsRead() {
  const { error } = await supabase.rpc('mark_notifications_read');
  if (error) {
    // Fallback: direct update (works when RLS allows own update)
    const user = await getCurrentUser();
    if (!user) return { error: error.message };
    const fallback = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', user.id)
      .eq('is_read', false);
    return { error: fallback.error?.message || null };
  }
  return { error: null };
}

