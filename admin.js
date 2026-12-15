import { getCurrentUser, getProfiles, getAllLogbooks, fetchLogbookStats, logoutUser, getHomePageForRole, escapeHtml, getInitials } from './logbook_service.js';

const currentUser = await getCurrentUser();
if (!currentUser) {
  window.location.replace('index.html');
} else if (currentUser.role !== 'admin') {
  window.location.replace(getHomePageForRole(currentUser.role));
} else {
  init();
}

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value;
}

function showError(target, message) {
  if (!target) return;
  target.innerHTML = `<div class="p-4 bg-red-50 border border-red-200 text-red-700 rounded-lg">${escapeHtml(message)}</div>`;
}

function roleBadge(role) {
  const r = String(role || '').toLowerCase();
  const styles = {
    admin: 'bg-cyan-100 text-cyan-800',
    supervisor: 'bg-amber-100 text-amber-800',
    student: 'bg-emerald-100 text-emerald-800',
  };
  const cls = styles[r] || 'bg-slate-100 text-slate-700';
  return `<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold capitalize ${cls}">${escapeHtml(role || 'unknown')}</span>`;
}

function activeBadge() {
  return `<span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700"><span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>Active</span>`;
}

function renderPeopleRows(items, emptyLabel, opts = {}) {
  const cols = opts.showStatus ? 4 : 4;
  if (!items.length) return `<tr><td class="p-4 text-slate-500" colspan="${cols}">${escapeHtml(emptyLabel)}</td></tr>`;
  return items.map((p) => `
    <tr class="hover:bg-slate-50/60">
      <td class="p-4">
        <div class="flex items-center gap-3">
          <div class="w-8 h-8 rounded-full bg-slate-200 text-slate-700 flex items-center justify-center text-xs font-semibold shrink-0">${escapeHtml(getInitials(p.fullname || p.email))}</div>
          <span class="font-medium text-slate-900">${escapeHtml(p.fullname || '—')}</span>
        </div>
      </td>
      <td class="p-4 text-slate-600">${escapeHtml(p.email || '—')}</td>
      <td class="p-4 text-slate-600">${escapeHtml(p.regno || '—')}</td>
      <td class="p-4">${opts.showStatus ? activeBadge() : roleBadge(p.role)}</td>
    </tr>`).join('');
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
  const tabLabels = {
    dashboard: 'Overview',
    users: 'All Users',
    students: 'Student Accounts',
    supervisors: 'Supervisor Accounts',
    system: 'System Data',
  };

  function switchTab(tabId) {
    panels.forEach((p) => p.classList.toggle('hidden', p.dataset.panel !== tabId));
    buttons.forEach((btn) => {
      const active = btn.dataset.tab === tabId;
      btn.classList.toggle('bg-cyan-600', active);
      btn.classList.toggle('text-white', active);
      btn.classList.toggle('text-slate-400', !active);
      btn.classList.toggle('hover:bg-slate-800', !active);
      btn.classList.toggle('hover:text-white', !active);
    });
    setText('page-title', tabLabels[tabId] || tabId);
  }
  buttons.forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));
  window.switchTab = switchTab;
  switchTab('dashboard');

  const statsTarget = document.getElementById('admin-stats');
  const usersBody = document.getElementById('users-table-body');
  const studentsBody = document.getElementById('students-table-body');
  const supervisorsBody = document.getElementById('supervisors-table-body');
  const recentUsersBody = document.getElementById('admin-recent-users-body');
  const roleBreakdown = document.getElementById('admin-role-breakdown');
  const systemStats = document.getElementById('admin-system-stats');
  const userSearch = document.getElementById('user-search');
  const userRoleFilter = document.getElementById('user-role-filter');

  try {
    const [profiles, stats, logbooks] = await Promise.all([
      getProfiles(),
      fetchLogbookStats({}),
      getAllLogbooks({ limit: 200 }),
    ]);

    const students = profiles.filter((p) => p.role === 'student');
    const supervisors = profiles.filter((p) => p.role === 'supervisor');
    const admins = profiles.filter((p) => p.role === 'admin');

    // Overview stats - user/system management focused (no review/approval metrics)
    if (statsTarget) {
      statsTarget.innerHTML = `
        <div class="bg-white p-6 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div><p class="text-sm text-slate-500 font-medium uppercase tracking-wider">Total users</p><h3 class="text-2xl font-bold mt-1 text-slate-900">${profiles.length}</h3><p class="text-xs text-slate-500 mt-1">All registered accounts</p></div>
          <div class="p-3 bg-cyan-50 rounded-lg text-cyan-700"><i data-lucide="users"></i></div>
        </div>
        <div class="bg-white p-6 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div><p class="text-sm text-slate-500 font-medium uppercase tracking-wider">Students</p><h3 class="text-2xl font-bold mt-1 text-slate-900">${students.length}</h3><p class="text-xs text-slate-500 mt-1">Submitting logbooks</p></div>
          <div class="p-3 bg-emerald-50 rounded-lg text-emerald-600"><i data-lucide="graduation-cap"></i></div>
        </div>
        <div class="bg-white p-6 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div><p class="text-sm text-slate-500 font-medium uppercase tracking-wider">Supervisors</p><h3 class="text-2xl font-bold mt-1 text-slate-900">${supervisors.length}</h3><p class="text-xs text-slate-500 mt-1">Reviewing submissions</p></div>
          <div class="p-3 bg-amber-50 rounded-lg text-amber-600"><i data-lucide="user-check"></i></div>
        </div>
        <div class="bg-white p-6 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div><p class="text-sm text-slate-500 font-medium uppercase tracking-wider">Logbook records</p><h3 class="text-2xl font-bold mt-1 text-slate-900">${stats.total || 0}</h3><p class="text-xs text-slate-500 mt-1">Stored in system</p></div>
          <div class="p-3 bg-indigo-50 rounded-lg text-indigo-600"><i data-lucide="database"></i></div>
        </div>`;
    }

    // Role breakdown
    if (roleBreakdown) {
      const totalUsers = profiles.length || 1;
      const rows = [
        { label: 'Students', count: students.length, color: 'bg-emerald-500', icon: 'graduation-cap' },
        { label: 'Supervisors', count: supervisors.length, color: 'bg-amber-500', icon: 'user-check' },
        { label: 'Administrators', count: admins.length, color: 'bg-cyan-500', icon: 'shield' },
      ];
      roleBreakdown.innerHTML = rows.map((row) => {
        const pct = Math.round((row.count / totalUsers) * 100);
        return `
          <div>
            <div class="flex items-center justify-between text-sm mb-1.5">
              <span class="flex items-center gap-2 font-medium text-slate-700"><i data-lucide="${row.icon}" class="w-4 h-4 text-slate-400"></i>${row.label}</span>
              <span class="text-slate-500">${row.count} <span class="text-slate-400">(${pct}%)</span></span>
            </div>
            <div class="h-2.5 bg-slate-100 rounded-full overflow-hidden">
              <div class="h-full ${row.color} rounded-full" style="width:${pct}%"></div>
            </div>
          </div>`;
      }).join('') + `
        <div class="pt-4 mt-4 border-t border-slate-100 text-sm text-slate-600 space-y-2">
          <div class="flex justify-between"><span>Total accounts</span><span class="font-semibold text-slate-800">${profiles.length}</span></div>
          <div class="flex justify-between"><span>Admin accounts</span><span class="font-medium text-cyan-700">${admins.length}</span></div>
        </div>`;
    }

    // Recent users (by created_at desc fallback to original order)
    const recentUsers = [...profiles].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || ''))).slice(0, 8);
    if (recentUsersBody) {
      recentUsersBody.innerHTML = recentUsers.length ? recentUsers.map((p) => `
        <tr class="hover:bg-slate-50/60">
          <td class="p-4 font-medium text-slate-900">${escapeHtml(p.fullname || '—')}</td>
          <td class="p-4 text-slate-600">${escapeHtml(p.email || '—')}</td>
          <td class="p-4 text-slate-600">${escapeHtml(p.regno || '—')}</td>
          <td class="p-4">${roleBadge(p.role)}</td>
        </tr>`).join('') : '<tr><td class="p-4 text-slate-500" colspan="4">No users found.</td></tr>';
    }

    // User directory with search/filter (admin-only user management)
    function getFilteredUsers() {
      const q = (userSearch?.value || '').trim().toLowerCase();
      const role = userRoleFilter?.value || 'all';
      return profiles.filter((p) => {
        const matchesRole = role === 'all' || p.role === role;
        const hay = `${p.fullname || ''} ${p.email || ''} ${p.regno || ''}`.toLowerCase();
        const matchesQ = !q || hay.includes(q);
        return matchesRole && matchesQ;
      });
    }

    function applyUserFilters() {
      const filtered = getFilteredUsers();
      if (usersBody) usersBody.innerHTML = renderPeopleRows(filtered, 'No users match your filters.');
      setText('admin-user-showing', String(filtered.length));
      setText('admin-user-count', String(profiles.length));
    }
    userSearch?.addEventListener('input', applyUserFilters);
    userRoleFilter?.addEventListener('change', applyUserFilters);
    applyUserFilters();

    // Admin-only: export filtered user directory as CSV
    const exportBtn = document.getElementById('export-users-btn');
    exportBtn?.addEventListener('click', () => {
      const rows = getFilteredUsers();
      const header = ['Full Name', 'Email', 'Reg No', 'Role'];
      const escapeCsv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const csv = [header, ...rows.map((p) => [p.fullname || '', p.email || '', p.regno || '', p.role || ''])].map((r) => r.map(escapeCsv).join(',')).join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'smartlogbook-users.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    });

    // Students / Supervisors tables
    if (studentsBody) studentsBody.innerHTML = renderPeopleRows(students, 'No student accounts found.', { showStatus: true });
    if (supervisorsBody) supervisorsBody.innerHTML = renderPeopleRows(supervisors, 'No supervisor accounts found.', { showStatus: true });
    setText('admin-student-count', String(students.length));
    setText('admin-supervisor-count', String(supervisors.length));

    // System data inventory (admin-appropriate: counts, not review actions)
    if (systemStats) {
      const distinctStudentsWithLogs = new Set(logbooks.map((l) => l.userId).filter(Boolean)).size;
      const latestLog = logbooks[0]; // getAllLogbooks returns desc by date
      const latestDate = latestLog?.date ? new Date(latestLog.date + 'T00:00:00').toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '—';
      systemStats.innerHTML = `
        <div class="bg-white p-6 rounded-xl border border-slate-200 shadow-sm">
          <p class="text-sm text-slate-500 font-medium uppercase tracking-wider">User profiles</p>
          <h3 class="text-2xl font-bold mt-1 text-slate-900">${profiles.length}</h3>
          <p class="text-xs text-slate-500 mt-1">Accounts in profiles table</p>
        </div>
        <div class="bg-white p-6 rounded-xl border border-slate-200 shadow-sm">
          <p class="text-sm text-slate-500 font-medium uppercase tracking-wider">Logbook records</p>
          <h3 class="text-2xl font-bold mt-1 text-slate-900">${stats.total || 0}</h3>
          <p class="text-xs text-slate-500 mt-1">Total entries stored</p>
        </div>
        <div class="bg-white p-6 rounded-xl border border-slate-200 shadow-sm">
          <p class="text-sm text-slate-500 font-medium uppercase tracking-wider">Students with entries</p>
          <h3 class="text-2xl font-bold mt-1 text-slate-900">${distinctStudentsWithLogs}</h3>
          <p class="text-xs text-slate-500 mt-1">Out of ${students.length} student accounts</p>
        </div>
        <div class="bg-white p-6 rounded-xl border border-slate-200 shadow-sm">
          <p class="text-sm text-slate-500 font-medium uppercase tracking-wider">Latest logbook date</p>
          <h3 class="text-2xl font-bold mt-1 text-slate-900">${escapeHtml(latestDate)}</h3>
          <p class="text-xs text-slate-500 mt-1">Most recent entry recorded</p>
        </div>`;
    }
  } catch (error) {
    console.error('Admin dashboard error:', error);
    const msg = `Unable to load admin data. ${error.message || 'Check your admin permissions and database policies.'}`;
    showError(statsTarget, msg);
    if (usersBody) usersBody.innerHTML = `<tr><td class="p-4 text-red-600" colspan="4">Unable to load users.</td></tr>`;
    if (recentUsersBody) recentUsersBody.innerHTML = `<tr><td class="p-4 text-red-600" colspan="4">Unable to load users.</td></tr>`;
  } finally {
    if (window.lucide?.createIcons) window.lucide.createIcons();
  }
}
