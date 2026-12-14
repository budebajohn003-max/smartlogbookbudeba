import {
  getCurrentUser,
  logoutUser,
  getMyLogbooks,
  getPendingLogbooks,
  fetchLogbookStats,
  fetchRecentLogbooks,
  getHomePageForRole,
  escapeHtml,
  formatDate,
  getInitials,
} from './logbook_service.js';

const page = window.location.pathname.split('/').pop() || '';

function requireRole(user, allowedRoles) {
  if (!user) {
    window.location.replace('index.html');
    return false;
  }
  if (!allowedRoles.includes(user.role)) {
    window.location.replace(getHomePageForRole(user.role));
    return false;
  }
  return true;
}

function bindLogout() {
  document.querySelectorAll('#logoutBtn, [data-logout]').forEach((button) => {
    button.addEventListener('click', async (event) => {
      event.preventDefault();
      const original = button.textContent;
      button.textContent = 'Logging out...';
      button.setAttribute('aria-busy', 'true');
      try {
        await logoutUser();
      } finally {
        window.location.href = 'index.html';
        button.textContent = original;
        button.removeAttribute('aria-busy');
      }
    });
  });
}

function renderUserIdentity(user) {
  document.querySelectorAll('[data-user-name], .user-name').forEach((el) => {
    el.textContent = user.fullname || user.email || 'User';
  });
  document.querySelectorAll('[data-user-role]').forEach((el) => {
    el.textContent = user.role;
  });
  document.querySelectorAll('[data-user-email]').forEach((el) => {
    el.textContent = user.email || '';
  });
  document.querySelectorAll('[data-user-avatar], .avatar').forEach((el) => {
    el.textContent = getInitials(user.fullname || user.email);
  });
}

function statusPill(status) {
  const normalized = String(status || 'Pending').toLowerCase();
  const cls = normalized === 'approved' ? 'approved' : normalized === 'rejected' ? 'rejected' : 'pending';
  return `<span class="status-pill ${cls}">${escapeHtml(status || 'Pending')}</span>`;
}

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value;
}

function showError(target, message) {
  if (!target) return;
  target.innerHTML = `<div class="error-state" role="alert">${escapeHtml(message)}</div>`;
}

async function renderStudentDashboard(user) {
  const statsTarget = document.getElementById('student-stats') || document.querySelector('.stats-cards');
  const recentTarget = document.getElementById('student-recent');
  try {
    const myLogbooks = await getMyLogbooks(user.id);
    const total = myLogbooks.length;
    const approved = myLogbooks.filter((entry) => entry.status === 'Approved').length;
    const pending = myLogbooks.filter((entry) => entry.status === 'Pending').length;
    const rejected = myLogbooks.filter((entry) => entry.status === 'Rejected').length;
    const approvalRate = total ? Math.round((approved / total) * 100) : 0;

    if (statsTarget) {
      statsTarget.innerHTML = `
        <article class="card"><i class="fa-solid fa-book-bookmark text-blue" aria-hidden="true"></i><h3>${total}</h3><p>Total logbooks</p></article>
        <article class="card"><i class="fa-solid fa-hourglass-half text-amber" aria-hidden="true"></i><h3>${pending}</h3><p>Pending review</p></article>
        <article class="card"><i class="fa-solid fa-circle-check text-green" aria-hidden="true"></i><h3>${approved}</h3><p>Approved</p></article>
        <article class="card"><i class="fa-solid fa-chart-line text-orange" aria-hidden="true"></i><h3>${approvalRate}%</h3><p>Approval rate</p></article>
      `;
    }

    if (recentTarget) {
      const recent = myLogbooks.slice(0, 5);
      recentTarget.innerHTML = recent.length ? `
        <div class="panel">
          <div class="panel-header"><h3>Recent logbooks</h3><a href="my_logbooks.html">View all</a></div>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Date</th><th>Activities</th><th>Status</th><th>Feedback</th></tr></thead>
              <tbody>
                ${recent.map((entry) => `
                  <tr>
                    <td>${escapeHtml(formatDate(entry.date))}</td>
                    <td>${escapeHtml(entry.activities || '—')}</td>
                    <td>${statusPill(entry.status)}</td>
                    <td class="muted">${escapeHtml(entry.reviewer_comment || 'No feedback yet')}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>` : `<div class="panel"><div class="empty-state">No logbooks yet. <a class="btn-link" href="add_logbook_page.html">Create your first logbook</a>.</div></div>`;
    }

    // Keep backward-compatible stat elements if present.
    setText('stat-total', String(total));
    setText('stat-approved', String(approved));
    setText('stat-pending', String(pending));
    setText('stat-rejected', String(rejected));
  } catch (error) {
    console.error('Unable to load student dashboard:', error);
    showError(statsTarget, 'Unable to load your dashboard data. Please refresh.');
  }
}

async function renderSupervisorDashboard() {
  const statsTarget = document.getElementById('supervisor-stats') || document.querySelector('[data-supervisor-stats]');
  const tableBody = document.getElementById('pending-table-body') || document.querySelector('tbody[data-pending-body]');
  try {
    const [pendingEntries, stats] = await Promise.all([getPendingLogbooks(), fetchLogbookStats({})]);
    const activeStudents = new Set((stats.entries || []).map((entry) => entry.user_id)).size;
    const approved = stats.byStatus?.Approved || 0;
    const approvalRate = stats.total ? Math.round((approved / stats.total) * 100) : 0;

    if (statsTarget) {
      statsTarget.innerHTML = `
        <div class="bg-white p-6 rounded-xl border border-gray-200 shadow-sm flex items-center justify-between"><div><p class="text-sm font-medium text-gray-500 uppercase tracking-wider">Pending approvals</p><p class="text-3xl font-bold text-gray-900 mt-1">${pendingEntries.length}</p></div><div class="p-3 bg-amber-50 text-amber-500 rounded-lg"><i class="fa-solid fa-hourglass-half text-2xl"></i></div></div>
        <div class="bg-white p-6 rounded-xl border border-gray-200 shadow-sm flex items-center justify-between"><div><p class="text-sm font-medium text-gray-500 uppercase tracking-wider">Total logbooks</p><p class="text-3xl font-bold text-gray-900 mt-1">${stats.total || 0}</p></div><div class="p-3 bg-indigo-50 text-indigo-500 rounded-lg"><i class="fa-solid fa-book-open text-2xl"></i></div></div>
        <div class="bg-white p-6 rounded-xl border border-gray-200 shadow-sm flex items-center justify-between"><div><p class="text-sm font-medium text-gray-500 uppercase tracking-wider">Active students</p><p class="text-3xl font-bold text-gray-900 mt-1">${activeStudents}</p></div><div class="p-3 bg-emerald-50 text-emerald-500 rounded-lg"><i class="fa-solid fa-graduation-cap text-2xl"></i></div></div>
        <div class="bg-white p-6 rounded-xl border border-gray-200 shadow-sm flex items-center justify-between"><div><p class="text-sm font-medium text-gray-500 uppercase tracking-wider">Approval rate</p><p class="text-3xl font-bold text-gray-900 mt-1">${approvalRate}%</p></div><div class="p-3 bg-sky-50 text-sky-500 rounded-lg"><i class="fa-solid fa-square-check text-2xl"></i></div></div>`;
    }

    if (tableBody) {
      const recent = pendingEntries.slice(0, 6);
      tableBody.innerHTML = recent.length ? recent.map((entry) => `
        <tr class="hover:bg-gray-50/70 transition-colors">
          <td class="px-6 py-4 font-medium text-gray-900">${escapeHtml(entry.studentName)}</td>
          <td class="px-6 py-4">${escapeHtml(formatDate(entry.date))}</td>
          <td class="px-6 py-4">${escapeHtml((entry.activities || '').slice(0, 60))}${(entry.activities || '').length > 60 ? '…' : ''}</td>
          <td class="px-6 py-4"><span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-800">Pending review</span></td>
          <td class="px-6 py-4 text-right"><a href="review.html?id=${encodeURIComponent(entry.id)}" class="bg-indigo-600 hover:bg-indigo-700 text-white text-xs px-3 py-1.5 rounded-md font-medium">Review</a></td>
        </tr>`).join('') : '<tr><td class="px-6 py-6 text-gray-500" colspan="5">No pending logbooks. You are all caught up.</td></tr>';
    }

    const pendingBadge = document.getElementById('pending-count-badge');
    if (pendingBadge) pendingBadge.textContent = String(pendingEntries.length);
  } catch (error) {
    console.error('Unable to load supervisor dashboard:', error);
    showError(statsTarget, 'Unable to load supervisor dashboard data. Please refresh.');
    if (tableBody) tableBody.innerHTML = '<tr><td class="px-6 py-6 text-red-600" colspan="5">Unable to load pending logbooks.</td></tr>';
  }
}

async function renderAdminDashboard() {
  const statsTarget = document.getElementById('admin-stats');
  const recentTarget = document.getElementById('admin-recent-body');
  if (!statsTarget && !recentTarget) return;
  try {
    const [profilesRes, stats, recent] = await Promise.all([
      // lazy import to keep this file small in scope; use service via dynamic call
      import('./logbook_service.js').then((m) => m.getProfiles()),
      fetchLogbookStats({}),
      fetchRecentLogbooks(8),
    ]);
    const profiles = profilesRes || [];
    const students = profiles.filter((p) => p.role === 'student').length;
    const supervisors = profiles.filter((p) => p.role === 'supervisor').length;
    const admins = profiles.filter((p) => p.role === 'admin').length;
    const pending = stats.byStatus?.Pending || 0;

    if (statsTarget) {
      statsTarget.innerHTML = `
        <div class="bg-white p-6 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between"><div><p class="text-sm text-slate-500 font-medium uppercase tracking-wider">Total users</p><h3 class="text-2xl font-bold mt-1">${profiles.length}</h3><p class="text-xs text-slate-500 mt-1">${admins} admin, ${supervisors} supervisors, ${students} students</p></div><div class="p-3 bg-indigo-50 rounded-lg text-indigo-600"><i data-lucide="users"></i></div></div>
        <div class="bg-white p-6 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between"><div><p class="text-sm text-slate-500 font-medium uppercase tracking-wider">Students</p><h3 class="text-2xl font-bold mt-1">${students}</h3><p class="text-xs text-slate-500 mt-1">Registered student accounts</p></div><div class="p-3 bg-emerald-50 rounded-lg text-emerald-600"><i data-lucide="graduation-cap"></i></div></div>
        <div class="bg-white p-6 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between"><div><p class="text-sm text-slate-500 font-medium uppercase tracking-wider">Pending reviews</p><h3 class="text-2xl font-bold mt-1">${pending}</h3><p class="text-xs text-slate-500 mt-1">Awaiting supervisor action</p></div><div class="p-3 bg-amber-50 rounded-lg text-amber-600"><i data-lucide="clock-3"></i></div></div>
        <div class="bg-white p-6 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between"><div><p class="text-sm text-slate-500 font-medium uppercase tracking-wider">Total logbooks</p><h3 class="text-2xl font-bold mt-1">${stats.total || 0}</h3><p class="text-xs text-slate-500 mt-1">All submitted entries</p></div><div class="p-3 bg-rose-50 rounded-lg text-rose-600"><i data-lucide="file-text"></i></div></div>`;
      if (window.lucide?.createIcons) window.lucide.createIcons();
    }

    if (recentTarget) {
      recentTarget.innerHTML = recent.length ? recent.map((entry) => `
        <tr>
          <td class="p-4 font-medium text-slate-900">${escapeHtml(entry.studentName)}</td>
          <td class="p-4 text-slate-500">${escapeHtml(formatDate(entry.date))}</td>
          <td class="p-4 text-slate-600">${escapeHtml((entry.activities || '').slice(0, 70))}${(entry.activities || '').length > 70 ? '…' : ''}</td>
          <td class="p-4">${statusPill(entry.status)}</td>
        </tr>`).join('') : '<tr><td class="p-4 text-slate-500" colspan="4">No logbook entries yet.</td></tr>';
    }
  } catch (error) {
    console.error('Unable to load admin dashboard:', error);
    showError(statsTarget, 'Unable to load admin dashboard data. Confirm your admin profile and Supabase RLS policies.');
  }
}

async function main() {
  const currentUser = await getCurrentUser();
  const pageRoleMap = {
    'student_dashboard.html': ['student'],
    'supervisor_dashboard.html': ['supervisor'],
    'admin_dashboard.html': ['admin'],
  };
  const allowedRoles = pageRoleMap[page];
  if (allowedRoles && !requireRole(currentUser, allowedRoles)) return;
  if (!currentUser) {
    // Non-dashboard pages may import this module in future; fail safely.
    window.location.replace('index.html');
    return;
  }

  bindLogout();
  renderUserIdentity(currentUser);

  try {
    if (page === 'student_dashboard.html') await renderStudentDashboard(currentUser);
    if (page === 'supervisor_dashboard.html') await renderSupervisorDashboard(currentUser);
    if (page === 'admin_dashboard.html') await renderAdminDashboard(currentUser);
  } catch (error) {
    console.error('Dashboard rendering error:', error);
  }
}

main();
