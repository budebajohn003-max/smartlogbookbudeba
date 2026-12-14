import { getCurrentUser, getProfiles, getAllLogbooks, fetchLogbookStats, logoutUser, getHomePageForRole, escapeHtml, formatDate, getInitials } from './logbook_service.js';

const currentUser = await getCurrentUser();
if (!currentUser) {
  window.location.replace('index.html');
} else if (currentUser.role !== 'admin') {
  window.location.replace(getHomePageForRole(currentUser.role));
} else {
  init();
}

function statusPill(status) {
  const normalized = String(status || 'Pending').toLowerCase();
  const cls = normalized === 'approved' ? 'bg-green-100 text-green-700' : normalized === 'rejected' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800';
  return `<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${cls}">${escapeHtml(status || 'Pending')}</span>`;
}

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value;
}

async function init() {
  document.querySelectorAll('[data-user-name]').forEach((el) => { el.textContent = currentUser.fullname || currentUser.email; });
  document.querySelectorAll('[data-user-avatar]').forEach((el) => { el.textContent = getInitials(currentUser.fullname || currentUser.email); });

  const logoutBtn = document.getElementById('logoutBtn');
  logoutBtn?.addEventListener('click', async (e) => {
    e.preventDefault();
    if (!confirm('Are you sure you want to log out?')) return;
    await logoutUser();
    window.location.href = 'index.html';
  });

  // Tab switching
  const buttons = Array.from(document.querySelectorAll('.nav-btn[data-tab]'));
  const panels = Array.from(document.querySelectorAll('[data-panel]'));
  function switchTab(tabId) {
    panels.forEach((p) => p.classList.toggle('hidden', p.dataset.panel !== tabId));
    buttons.forEach((btn) => {
      const active = btn.dataset.tab === tabId;
      btn.classList.toggle('bg-indigo-600', active);
      btn.classList.toggle('text-white', active);
      btn.classList.toggle('text-slate-400', !active);
      btn.classList.toggle('hover:bg-slate-800', !active);
      btn.classList.toggle('hover:text-white', !active);
    });
    setText('page-title', tabId.charAt(0).toUpperCase() + tabId.slice(1));
  }
  buttons.forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));
  window.switchTab = switchTab;
  switchTab('dashboard');

  const statsTarget = document.getElementById('admin-stats');
  const usersBody = document.getElementById('users-table-body');
  const studentsBody = document.getElementById('students-table-body');
  const supervisorsBody = document.getElementById('supervisors-table-body');
  const logbooksBody = document.getElementById('admin-logbooks-body');
  const recentBody = document.getElementById('admin-recent-body');
  const reportStats = document.getElementById('admin-report-stats');

  try {
    const [profiles, stats, logbooks] = await Promise.all([
      getProfiles(),
      fetchLogbookStats({}),
      getAllLogbooks({ limit: 100 }),
    ]);

    const students = profiles.filter((p) => p.role === 'student');
    const supervisors = profiles.filter((p) => p.role === 'supervisor');
    const admins = profiles.filter((p) => p.role === 'admin');
    const pending = stats.byStatus?.Pending || 0;

    if (statsTarget) {
      statsTarget.innerHTML = `
        <div class="bg-white p-6 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between"><div><p class="text-sm text-slate-500 font-medium uppercase tracking-wider">Total users</p><h3 class="text-2xl font-bold mt-1">${profiles.length}</h3><p class="text-xs text-slate-500 mt-1">${admins.length} admins, ${supervisors.length} supervisors, ${students.length} students</p></div><div class="p-3 bg-indigo-50 rounded-lg text-indigo-600"><i data-lucide="users"></i></div></div>
        <div class="bg-white p-6 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between"><div><p class="text-sm text-slate-500 font-medium uppercase tracking-wider">Students</p><h3 class="text-2xl font-bold mt-1">${students.length}</h3></div><div class="p-3 bg-emerald-50 rounded-lg text-emerald-600"><i data-lucide="graduation-cap"></i></div></div>
        <div class="bg-white p-6 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between"><div><p class="text-sm text-slate-500 font-medium uppercase tracking-wider">Pending reviews</p><h3 class="text-2xl font-bold mt-1">${pending}</h3></div><div class="p-3 bg-amber-50 rounded-lg text-amber-600"><i data-lucide="clock-3"></i></div></div>
        <div class="bg-white p-6 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between"><div><p class="text-sm text-slate-500 font-medium uppercase tracking-wider">Total logbooks</p><h3 class="text-2xl font-bold mt-1">${stats.total || 0}</h3></div><div class="p-3 bg-rose-50 rounded-lg text-rose-600"><i data-lucide="file-text"></i></div></div>`;
    }

    const renderPeopleRows = (items, emptyLabel) => items.length ? items.map((p) => `
      <tr>
        <td class="p-4 font-medium text-slate-900">${escapeHtml(p.fullname || '—')}</td>
        <td class="p-4 text-slate-500">${escapeHtml(p.email || '—')}</td>
        <td class="p-4 text-slate-500">${escapeHtml(p.regno || '—')}</td>
        <td class="p-4"><span class="px-2 py-1 bg-slate-100 text-slate-700 rounded-full text-xs font-semibold capitalize">${escapeHtml(p.role)}</span></td>
      </tr>`).join('') : `<tr><td class="p-4 text-slate-500" colspan="4">${escapeHtml(emptyLabel)}</td></tr>`;

    if (usersBody) usersBody.innerHTML = renderPeopleRows(profiles, 'No users found.');
    if (studentsBody) studentsBody.innerHTML = renderPeopleRows(students, 'No students found.');
    if (supervisorsBody) supervisorsBody.innerHTML = renderPeopleRows(supervisors, 'No supervisors found.');

    if (recentBody) {
      recentBody.innerHTML = logbooks.length ? logbooks.slice(0, 8).map((entry) => `
        <tr>
          <td class="p-4 font-medium text-slate-900">${escapeHtml(entry.studentName)}</td>
          <td class="p-4 text-slate-500">${escapeHtml(formatDate(entry.date))}</td>
          <td class="p-4 text-slate-600">${escapeHtml((entry.activities || '').slice(0, 70))}${(entry.activities || '').length > 70 ? '…' : ''}</td>
          <td class="p-4">${statusPill(entry.status)}</td>
        </tr>`).join('') : '<tr><td class="p-4 text-slate-500" colspan="4">No logbook entries yet.</td></tr>';
    }

    if (logbooksBody) {
      logbooksBody.innerHTML = logbooks.length ? logbooks.map((entry) => `
        <tr>
          <td class="p-4 font-medium text-slate-900">${escapeHtml(entry.studentName)}</td>
          <td class="p-4 text-slate-500">${escapeHtml(formatDate(entry.date))}</td>
          <td class="p-4 text-slate-600">${escapeHtml(entry.location || '—')}</td>
          <td class="p-4">${statusPill(entry.status)}</td>
          <td class="p-4"><a class="text-indigo-600 hover:text-indigo-800 font-medium" href="review.html?id=${encodeURIComponent(entry.id)}">Review</a></td>
        </tr>`).join('') : '<tr><td class="p-4 text-slate-500" colspan="5">No logbook entries found.</td></tr>';
    }

    if (reportStats) {
      reportStats.innerHTML = `
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div class="p-4 bg-slate-50 border border-slate-200 rounded-lg"><p class="text-xs uppercase tracking-wider text-slate-500">Pending</p><p class="text-2xl font-bold text-slate-900 mt-1">${stats.byStatus?.Pending || 0}</p></div>
          <div class="p-4 bg-slate-50 border border-slate-200 rounded-lg"><p class="text-xs uppercase tracking-wider text-slate-500">Approved</p><p class="text-2xl font-bold text-slate-900 mt-1">${stats.byStatus?.Approved || 0}</p></div>
          <div class="p-4 bg-slate-50 border border-slate-200 rounded-lg"><p class="text-xs uppercase tracking-wider text-slate-500">Rejected</p><p class="text-2xl font-bold text-slate-900 mt-1">${stats.byStatus?.Rejected || 0}</p></div>
        </div>`;
    }

    setText('admin-user-count', String(profiles.length));
  } catch (error) {
    console.error('Admin dashboard error:', error);
    const msg = `<div class="p-4 bg-red-50 border border-red-200 text-red-700 rounded-lg">Unable to load admin data. ${escapeHtml(error.message || 'Check your admin permissions and database policies.')}</div>`;
    if (statsTarget) statsTarget.innerHTML = msg;
    if (usersBody) usersBody.innerHTML = `<tr><td class="p-4 text-red-600" colspan="4">Unable to load users.</td></tr>`;
  } finally {
    if (window.lucide?.createIcons) window.lucide.createIcons();
  }
}
