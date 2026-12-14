import { supabase } from './supabase_client.js';
import { uploadLogbookPhoto } from './cloudinary.js';

export function normalizeRole(role) {
  return role ? String(role).trim().toLowerCase() : 'student';
}

export function getHomePageForRole(role) {
  const normalized = normalizeRole(role);
  if (normalized === 'admin') return 'admin_dashboard.html';
  if (normalized === 'supervisor') return 'supervisor_dashboard.html';
  return 'student_dashboard.html';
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
  return {
    id: row.id,
    fullname: row.full_name || row.email || 'User',
    regno: row.registration_number || '',
    email: row.email || '',
    role: normalizeRole(row.role),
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

export async function getCurrentUser() {
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return null;
  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id, full_name, registration_number, email, role, created_at')
    .eq('id', user.id)
    .maybeSingle();
  if (profileError) {
    console.error('Unable to load profile:', profileError.message);
  }
  if (profile) return profileFromRow(profile);
  // Fallback when a profile row is missing; role defaults to student for safety.
  return {
    id: user.id,
    fullname: user.user_metadata?.full_name || user.email || 'User',
    regno: user.user_metadata?.registration_number || '',
    email: user.email || '',
    role: 'student',
    createdAt: user.created_at || null,
  };
}

export async function registerUser({ fullname, regno, email, password }) {
  if (!fullname || !regno || !email || !password) {
    return { data: null, error: 'All fields are required.' };
  }
  const cleanEmail = email.trim().toLowerCase();
  const { data, error } = await supabase.auth.signUp({
    email: cleanEmail,
    password,
    options: { data: { full_name: fullname.trim(), registration_number: regno.trim() } },
  });
  if (error) return { data: null, error: error.message };
  return { data: data.user, error: null };
}

export async function loginUser({ email, password }) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error) return { data: null, error: error.message };

  const profile = await getCurrentUser();
  if (profile) return { data: profile, error: null };

  // Fallback when a profile row is missing; keep return shape consistent.
  return {
    data: {
      id: data.user.id,
      fullname: data.user.user_metadata?.full_name || data.user.email || 'User',
      regno: data.user.user_metadata?.registration_number || '',
      email: data.user.email || '',
      role: 'student',
      createdAt: data.user.created_at || null,
    },
    error: null,
  };
}

export async function logoutUser() {
  return supabase.auth.signOut();
}

export async function createLogbookEntry(entry, photoFile = null) {
  const currentUser = await getCurrentUser();
  if (!currentUser) return { data: null, error: 'Please sign in to submit a logbook.' };
  if (currentUser.role !== 'student') {
    return { data: null, error: 'Only student accounts can create logbook entries.' };
  }
  if (!entry?.date || !entry?.activities?.trim()) {
    return { data: null, error: 'Date and activities are required.' };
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
  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, registration_number, email, role, created_at')
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data || []).map(profileFromRow);
}
