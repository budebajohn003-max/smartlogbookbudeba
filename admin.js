import {
  getCurrentUser,
  getProfiles,
  getAllLogbooks,
  fetchLogbookStats,
  logoutUser,
  getLandingPage,
  escapeHtml,
  getInitials,
  formatDate,
  getCourses,
  getAllEnrolments,
  adminSetAccountStatus,
  adminCreateCourse,
  adminUpdateCourse,
  adminReviewEnrolment,
} from './logbook_service.js';

const currentUser = await getCurrentUser();
if (!currentUser) {
  window.location.replace('index.html');
} else if (currentUser.role !== 'admin') {
  window.location.replace(getLandingPage(currentUser));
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

function statusBadge(status, label) {
  const key = String(status || 'Pending').trim().toLowerCase();
  const styles = {
    approved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    pending: 'bg-amber-50 text-amber-700 border-amber-200',
    rejected: 'bg-rose-50 text-rose-700 border-rose-200',
  };
  const cls = styles[key] || 'bg-slate-50 text-slate-700 border-slate-200';
  const dot = key === 'approved' ? 'bg-emerald-500' : key === 'rejected' ? 'bg-rose-500' : 'bg-amber-500';
  return `<span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${cls}"><span class="w-1.5 h-1.5 rounded-full ${dot}"></span>${escapeHtml(label || status || 'Pending')}</span>`;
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
      <td class="p-4">${opts.showStatus ? statusBadge(p.status) : roleBadge(p.role)}</td>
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
    registrations: 'Registration Approvals',
    courses: 'Course Catalogue',
    enrolments: 'Enrolment Verification',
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
    const [profiles, stats, logbooks, courses, enrolments] = await Promise.all([
      getProfiles(),
      fetchLogbookStats({}),
      getAllLogbooks({ limit: 200 }),
      getCourses({ activeOnly: false }).catch(() => []),
      getAllEnrolments().catch(() => []),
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

    if (statsTarget) {
      const pendingRegs = profiles.filter((p) => p.role === 'student' && p.status === 'Pending').length;
      const pendingEnrolments = enrolments.filter((e) => e.status === 'Pending').length;
      statsTarget.insertAdjacentHTML('beforeend', `
        <div class="bg-white p-6 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div><p class="text-sm text-slate-500 font-medium uppercase tracking-wider">Pending registrations</p><h3 class="text-2xl font-bold mt-1 text-slate-900">${pendingRegs}</h3><p class="text-xs text-slate-500 mt-1">Awaiting admin approval</p></div>
          <div class="p-3 bg-amber-50 rounded-lg text-amber-700"><i data-lucide="clipboard-check"></i></div>
        </div>
        <div class="bg-white p-6 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div><p class="text-sm text-slate-500 font-medium uppercase tracking-wider">Pending enrolments</p><h3 class="text-2xl font-bold mt-1 text-slate-900">${pendingEnrolments}</h3><p class="text-xs text-slate-500 mt-1">Awaiting verification</p></div>
          <div class="p-3 bg-indigo-50 rounded-lg text-indigo-700"><i data-lucide="list-checks"></i></div>
        </div>`);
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

    // -----------------------------------------------------------------------
    // Registration approvals, courses and enrolment verification
    // -----------------------------------------------------------------------
    const registrationsBody = document.getElementById('registrations-table-body');
    const registrationFilter = document.getElementById('registration-filter');
    const registrationStatus = document.getElementById('registration-status');
    const coursesBody = document.getElementById('courses-table-body');
    const courseForm = document.getElementById('course-form');
    const courseFormStatus = document.getElementById('course-form-status');
    const enrolmentsBody = document.getElementById('enrolments-table-body');
    const enrolmentStatus = document.getElementById('enrolment-status');

    function setBlockStatus(el, message, type = 'error') {
      if (!el) return;
      el.textContent = message || '';
      el.className = `${message ? 'block p-3 rounded-lg text-sm ' : 'hidden '}${type === 'success' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : type === 'info' ? 'bg-cyan-50 text-cyan-700 border border-cyan-200' : 'bg-rose-50 text-rose-700 border border-rose-200'}`.trim();
    }

    function renderRegistrations() {
      if (!registrationsBody) return;
      const filter = registrationFilter?.value || 'Pending';
      const order = { Pending: 0, Rejected: 1, Approved: 2 };
      const list = students
        .filter((p) => filter === 'all' || p.status === filter)
        .sort((a, b) => (order[a.status] ?? 3) - (order[b.status] ?? 3) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      registrationsBody.innerHTML = list.length ? list.map((p) => {
        const status = p.status || 'Pending';
        const actions = [
          status !== 'Approved' ? `<button type="button" data-reg-action="approve" data-user-id="${escapeHtml(p.id)}" class="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700">Approve</button>` : '',
          status !== 'Rejected' ? `<button type="button" data-reg-action="reject" data-user-id="${escapeHtml(p.id)}" class="px-3 py-1.5 rounded-lg border border-rose-300 text-rose-700 text-xs font-semibold hover:bg-rose-50">Reject</button>` : '',
        ].join(' ');
        return `
          <tr class="hover:bg-slate-50/60">
            <td class="p-4"><div class="flex items-center gap-3"><div class="w-8 h-8 rounded-full bg-slate-200 text-slate-700 flex items-center justify-center text-xs font-semibold shrink-0">${escapeHtml(getInitials(p.fullname || p.email))}</div><span class="font-medium text-slate-900">${escapeHtml(p.fullname || '—')}</span></div></td>
            <td class="p-4 text-slate-600">${escapeHtml(p.email || '—')}</td>
            <td class="p-4 text-slate-600">${escapeHtml(p.regno || '—')}</td>
            <td class="p-4">${statusBadge(status)}</td>
            <td class="p-4 text-slate-500">${escapeHtml(formatDate(p.createdAt))}</td>
            <td class="p-4 text-right"><div class="flex justify-end gap-2 flex-wrap">${actions}</div>${status === 'Rejected' && p.statusNote ? `<p class="text-xs text-rose-600 mt-1">${escapeHtml(p.statusNote)}</p>` : ''}</td>
          </tr>`;
      }).join('') : `<tr><td class="p-4 text-slate-500" colspan="6">No registrations match this filter.</td></tr>`;
    }

    function renderCoursesTable() {
      if (!coursesBody) return;
      coursesBody.innerHTML = courses.length ? courses.map((course) => `
        <tr class="hover:bg-slate-50/60">
          <td class="p-4 font-semibold text-slate-900">${escapeHtml(course.code)}</td>
          <td class="p-4 text-slate-700">${escapeHtml(course.name)}${course.description ? `<p class="text-xs text-slate-500 mt-1">${escapeHtml(course.description)}</p>` : ''}</td>
          <td class="p-4 text-slate-600">${escapeHtml(course.department || '—')}</td>
          <td class="p-4 text-slate-600">${course.durationMonths ? `${escapeHtml(course.durationMonths)} mo` : '—'}</td>
          <td class="p-4">${statusBadge(course.isActive ? 'Approved' : 'Rejected')}</td>
          <td class="p-4 text-right"><button type="button" data-course-action="toggle" data-course-id="${escapeHtml(course.id)}" class="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50">${course.isActive ? 'Deactivate' : 'Activate'}</button></td>
        </tr>`).join('') : `<tr><td class="p-4 text-slate-500" colspan="6">No courses yet. Add one above, or run enrolment_schema.sql if enrolment tables are missing.</td></tr>`;
    }

    function renderEnrolmentsTable() {
      if (!enrolmentsBody) return;
      enrolmentsBody.innerHTML = enrolments.length ? enrolments.map((item) => {
        const actions = item.status === 'Pending' ? `
          <div class="flex justify-end gap-2 flex-wrap">
            <button type="button" data-enrol-action="approve" data-enrol-id="${escapeHtml(item.id)}" class="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700">Verify</button>
            <button type="button" data-enrol-action="reject" data-enrol-id="${escapeHtml(item.id)}" class="px-3 py-1.5 rounded-lg border border-rose-300 text-rose-700 text-xs font-semibold hover:bg-rose-50">Reject</button>
          </div>` : `<span class="text-xs text-slate-400">Reviewed</span>`;
        return `
          <tr class="hover:bg-slate-50/60">
            <td class="p-4"><span class="font-medium text-slate-900">${escapeHtml(item.studentName || 'Student')}</span><p class="text-xs text-slate-500">${escapeHtml(item.studentRegno || item.studentEmail || '')}</p></td>
            <td class="p-4 text-slate-700"><span class="font-medium">${escapeHtml(item.courseName)}</span><p class="text-xs text-slate-500">${escapeHtml(item.courseCode)}</p></td>
            <td class="p-4 text-slate-500">${escapeHtml(formatDate(item.createdAt))}</td>
            <td class="p-4">${statusBadge(item.status)}</td>
            <td class="p-4 text-slate-600 text-xs">${escapeHtml(item.reviewerComment || '—')}</td>
            <td class="p-4 text-right">${actions}</td>
          </tr>`;
      }).join('') : `<tr><td class="p-4 text-slate-500" colspan="6">No enrolment applications yet.</td></tr>`;
    }

    function refreshApprovalViews() {
      renderRegistrations();
      renderCoursesTable();
      renderEnrolmentsTable();
      if (studentsBody) studentsBody.innerHTML = renderPeopleRows(students, 'No student accounts found.', { showStatus: true });
      setText('registration-pending-count', String(students.filter((p) => p.status === 'Pending').length));
      setText('enrolment-pending-count', String(enrolments.filter((e) => e.status === 'Pending').length));
      if (window.lucide?.createIcons) window.lucide.createIcons();
    }

    registrationFilter?.addEventListener('change', renderRegistrations);

    registrationsBody?.addEventListener('click', async (event) => {
      const button = event.target.closest('[data-reg-action]');
      if (!button) return;
      const action = button.dataset.regAction;
      const note = action === 'reject' ? (prompt('Reason for rejection (optional):') || '') : '';
      button.disabled = true;
      setBlockStatus(registrationStatus, 'Saving…', 'info');
      const { error } = await adminSetAccountStatus({
        userId: button.dataset.userId,
        status: action === 'approve' ? 'Approved' : 'Rejected',
        note,
      });
      button.disabled = false;
      if (error) {
        setBlockStatus(registrationStatus, error);
        return;
      }
      const profile = students.find((p) => p.id === button.dataset.userId);
      if (profile) {
        profile.status = action === 'approve' ? 'Approved' : 'Rejected';
        profile.statusNote = note;
      }
      setBlockStatus(registrationStatus, `Registration ${action === 'approve' ? 'approved' : 'rejected'}.`, 'success');
      refreshApprovalViews();
    });

    courseForm?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const payload = {
        code: document.getElementById('course-code')?.value,
        name: document.getElementById('course-name')?.value,
        department: document.getElementById('course-department')?.value,
        description: document.getElementById('course-description')?.value,
        durationMonths: document.getElementById('course-duration')?.value,
      };
      const submitButton = courseForm.querySelector('button[type="submit"]');
      if (submitButton) submitButton.disabled = true;
      setBlockStatus(courseFormStatus, 'Adding course…', 'info');
      const { data, error } = await adminCreateCourse(payload);
      if (submitButton) submitButton.disabled = false;
      if (error) {
        setBlockStatus(courseFormStatus, error);
        return;
      }
      courses.push(data);
      courses.sort((a, b) => a.code.localeCompare(b.code));
      courseForm.reset();
      setBlockStatus(courseFormStatus, `Course ${data.code} added.`, 'success');
      refreshApprovalViews();
    });

    coursesBody?.addEventListener('click', async (event) => {
      const button = event.target.closest('[data-course-action]');
      if (!button) return;
      const course = courses.find((c) => c.id === button.dataset.courseId);
      if (!course) return;
      button.disabled = true;
      setBlockStatus(courseFormStatus, 'Updating course…', 'info');
      const { data, error } = await adminUpdateCourse({ ...course, isActive: !course.isActive });
      button.disabled = false;
      if (error) {
        setBlockStatus(courseFormStatus, error);
        return;
      }
      course.isActive = data.isActive;
      setBlockStatus(courseFormStatus, `Course ${course.code} ${course.isActive ? 'activated' : 'deactivated'}.`, 'success');
      refreshApprovalViews();
    });

    enrolmentsBody?.addEventListener('click', async (event) => {
      const button = event.target.closest('[data-enrol-action]');
      if (!button) return;
      const action = button.dataset.enrolAction;
      const comment = action === 'reject' ? (prompt('Reason for rejection (required):') || '') : 'Verified by administrator.';
      if (action === 'reject' && !comment.trim()) {
        setBlockStatus(enrolmentStatus, 'A reason is required to reject an enrolment.');
        return;
      }
      button.disabled = true;
      setBlockStatus(enrolmentStatus, 'Saving…', 'info');
      const { data, error } = await adminReviewEnrolment({
        id: button.dataset.enrolId,
        status: action === 'approve' ? 'Approved' : 'Rejected',
        comment,
      });
      button.disabled = false;
      if (error) {
        setBlockStatus(enrolmentStatus, error);
        return;
      }
      const item = enrolments.find((e) => e.id === data.id);
      if (item) {
        item.status = data.status;
        item.reviewerComment = data.reviewerComment;
        item.verifiedAt = data.verifiedAt;
      }
      setBlockStatus(enrolmentStatus, `Enrolment ${action === 'approve' ? 'verified' : 'rejected'}.`, 'success');
      refreshApprovalViews();
    });

    refreshApprovalViews();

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
    const failRow = (el, cols) => { if (el) el.innerHTML = `<tr><td class="p-4 text-red-600" colspan="${cols}">Unable to load data. Did you run enrolment_schema.sql?</td></tr>`; };
    failRow(document.getElementById('registrations-table-body'), 6);
    failRow(document.getElementById('courses-table-body'), 6);
    failRow(document.getElementById('enrolments-table-body'), 6);
  } finally {
    if (window.lucide?.createIcons) window.lucide.createIcons();
  }
}
