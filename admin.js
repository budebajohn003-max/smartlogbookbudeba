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
  getAcademicProgrammes,
  getAcademicYears,
  getAcademicLevels,
  getStudentRecords,
  getAllStudentEnrolments,
  getEnrolmentCourses,
  getProgrammeCourses,
  adminCreateProgramme,
  adminSetProgrammeActive,
  adminCreateAcademicYear,
  adminSetAcademicYearActive,
  adminCreateAcademicLevel,
  adminSetAcademicLevelActive,
  adminAssignCourseToProgramme,
  adminRemoveCourseFromProgramme,
  adminCreateStudentRecord,
  adminSetStudentRecordActive,
  adminCreateStudentEnrolment,
  adminSetStudentEnrolmentStatus,
  adminAssignCourseToEnrolment,
  adminRemoveCourseFromEnrolment,
  lookupStudentRecord,
  getVerificationActions,
  adminVerifyStudent,
  adminSetVerificationStatus,
  adminReactivateStudent,
  adminLogVerificationView,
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
  const raw = String(status || 'Pending').trim();
  const key = raw.toLowerCase();
  const display = label || (key === 'active' ? 'Active' : key === 'verified' ? 'Approved' : key === 'approved' ? 'Approved' : key === 'suspended' ? 'Suspended' : key === 'rejected' ? 'Rejected' : 'Pending');
  const styles = {
    approved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    verified: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    pending: 'bg-amber-50 text-amber-700 border-amber-200',
    rejected: 'bg-rose-50 text-rose-700 border-rose-200',
    suspended: 'bg-slate-100 text-slate-700 border-slate-300',
  };
  const cls = styles[key] || 'bg-slate-50 text-slate-700 border-slate-200';
  const dot = (key === 'approved' || key === 'verified' || key === 'active') ? 'bg-emerald-500' : key === 'rejected' ? 'bg-rose-500' : key === 'suspended' ? 'bg-slate-500' : 'bg-amber-500';
  return `<span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${cls}"><span class="w-1.5 h-1.5 rounded-full ${dot}"></span>${escapeHtml(display)}</span>`;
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
    academic: 'Academic Management',
    records: 'Student Records',
    verification: 'Student Verification',
    'academic-enrolments': 'Academic Enrolments',
    users: 'All Users',
    registrations: 'Registration Approvals',
    courses: 'Course Catalogue',
    enrolments: 'Course Requests',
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
    const [profiles, stats, logbooks, courses, enrolments, programmes, years, levels, studentRecords, studentEnrolments] = await Promise.all([
      getProfiles(),
      fetchLogbookStats({}),
      getAllLogbooks({ limit: 200 }),
      getCourses({ activeOnly: false }).catch(() => []),
      getAllEnrolments().catch(() => []),
      getAcademicProgrammes({ activeOnly: false }).catch(() => []),
      getAcademicYears({ activeOnly: false }).catch(() => []),
      getAcademicLevels({ activeOnly: false }).catch(() => []),
      getStudentRecords({}).catch(() => []),
      getAllStudentEnrolments().catch(() => []),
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
      const pendingRegs = profiles.filter((p) => p.role === 'student' && String(p.verificationStatus || 'Pending') === 'Pending').length;
      const pendingEnrolments = enrolments.filter((e) => e.status === 'Pending').length;
      statsTarget.insertAdjacentHTML('beforeend', `
        <div class="bg-white p-6 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div><p class="text-sm text-slate-500 font-medium uppercase tracking-wider">Pending verification</p><h3 class="text-2xl font-bold mt-1 text-slate-900">${pendingRegs}</h3><p class="text-xs text-slate-500 mt-1">Awaiting verification</p></div>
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
      const order = { Pending: 0, Rejected: 1, Suspended: 2, Approved: 3 };
      const list = students
        .filter((p) => filter === 'all' || p.status === filter)
        .sort((a, b) => (order[a.status] ?? 4) - (order[b.status] ?? 4) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      registrationsBody.innerHTML = list.length ? list.map((p) => {
        const status = p.status || 'Pending';
        const verification = String(p.verificationStatus || 'Pending');
        const needsVerification = verification !== 'Approved';
        const actions = [
          needsVerification
            ? `<button type="button" data-reg-action="verify-tab" class="px-3 py-1.5 rounded-lg border border-cyan-300 text-cyan-700 text-xs font-semibold hover:bg-cyan-50">Verify first</button>`
            : (status !== 'Active' && status !== 'Approved') ? `<button type="button" data-reg-action="approve" data-user-id="${escapeHtml(p.id)}" class="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700">Approve</button>` : '',
          status !== 'Rejected' ? `<button type="button" data-reg-action="reject" data-user-id="${escapeHtml(p.id)}" class="px-3 py-1.5 rounded-lg border border-rose-300 text-rose-700 text-xs font-semibold hover:bg-rose-50">Reject</button>` : '',
          status === 'Suspended' ? `<button type="button" data-reg-action="reactivate" data-user-id="${escapeHtml(p.id)}" class="px-3 py-1.5 rounded-lg bg-cyan-600 text-white text-xs font-semibold hover:bg-cyan-700">Reactivate</button>` : '',
        ].join(' ');
        return `
          <tr class="hover:bg-slate-50/60">
            <td class="p-4"><div class="flex items-center gap-3"><div class="w-8 h-8 rounded-full bg-slate-200 text-slate-700 flex items-center justify-center text-xs font-semibold shrink-0">${escapeHtml(getInitials(p.fullname || p.email))}</div><span class="font-medium text-slate-900">${escapeHtml(p.fullname || '—')}</span></div></td>
            <td class="p-4 text-slate-600">${escapeHtml(p.email || '—')}</td>
            <td class="p-4 text-slate-600">${escapeHtml(p.regno || '—')}</td>
            <td class="p-4">${statusBadge(status)}</td>
            <td class="p-4 text-slate-500">${escapeHtml(formatDate(p.createdAt))}</td>
            <td class="p-4 text-right"><div class="flex justify-end gap-2 flex-wrap">${actions}</div>${status === 'Rejected' && p.statusNote ? `<p class="text-xs text-rose-600 mt-1">${escapeHtml(p.statusNote)}</p>` : ''}${status === 'Suspended' && (p.suspendedReason || p.statusNote) ? `<p class="text-xs text-slate-600 mt-1">${escapeHtml(p.suspendedReason || p.statusNote)}</p>` : ''}</td>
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
      if (action === 'verify-tab') {
        window.switchTab?.('verification');
        return;
      }
      const note = action === 'reject'
        ? (prompt('Reason for rejection (optional):') || '')
        : action === 'reactivate' ? (prompt('Reason for reactivation (optional):') || '') : (prompt('Approval comment (optional):') || 'Approved after verification.');
      if (action === 'reject' && !note.trim()) {
        setBlockStatus(registrationStatus, 'A reason is required to reject a registration.');
        return;
      }
      button.disabled = true;
      setBlockStatus(registrationStatus, 'Saving…', 'info');
      let result;
      if (action === 'reactivate') {
        result = await adminReactivateStudent({ studentId: button.dataset.userId, reason: note });
      } else {
        result = await adminSetAccountStatus({
          userId: button.dataset.userId,
          status: action === 'approve' ? 'Approved' : 'Rejected',
          note,
        });
      }
      button.disabled = false;
      if (result.error) {
        setBlockStatus(registrationStatus, result.error);
        return;
      }
      const profile = students.find((p) => p.id === button.dataset.userId);
      if (profile && result.data) Object.assign(profile, result.data);
      const msg = action === 'approve' ? 'approved' : action === 'reactivate' ? 'reactivated' : 'rejected';
      setBlockStatus(registrationStatus, `Registration ${msg}.`, 'success');
      refreshApprovalViews();
      refreshVerification?.();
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

    // -----------------------------------------------------------------------
    // Academic management, official records and academic enrolments
    // -----------------------------------------------------------------------
    const academicStatus = document.getElementById('academic-status');
    const programmesBody = document.getElementById('programmes-table-body');
    const yearsBody = document.getElementById('years-table-body');
    const levelsBody = document.getElementById('levels-table-body');
    const mappingSelect = document.getElementById('mapping-programme-select');
    const courseAssignList = document.getElementById('course-assign-list');
    const programmeCoursesBody = document.getElementById('programme-courses-body');
    const recordsBody = document.getElementById('records-table-body');
    const recordSearch = document.getElementById('record-search');
    const recordForm = document.getElementById('record-form');
    const recordStatus = document.getElementById('record-status');
    const academicEnrolmentsBody = document.getElementById('student-academic-enrolments-body');
    const academicEnrolmentForm = document.getElementById('enrolment-form');
    const academicEnrolmentStatus = document.getElementById('academic-enrolment-status');

    const enrolmentCourseMap = new Map();
    await Promise.all(studentEnrolments.map(async (item) => {
      enrolmentCourseMap.set(item.id, await getEnrolmentCourses(item.id).catch(() => []));
    }));
    let programmeCourses = [];

    function fillSelect(element, items, valueKey, labelFn, placeholder) {
      if (!element) return;
      const first = element.options[0]?.outerHTML || `<option value="">${escapeHtml(placeholder)}</option>`;
      element.innerHTML = first + items.map((item) => `<option value="${escapeHtml(item[valueKey])}">${escapeHtml(labelFn(item))}</option>`).join('');
    }

    function activeBadge(active) {
      return statusBadge(active ? 'Approved' : 'Rejected', active ? 'Active' : 'Inactive');
    }

    function renderAcademicTables() {
      if (programmesBody) {
        programmesBody.innerHTML = programmes.length ? programmes.map((item) => `
          <tr class="hover:bg-slate-50/60">
            <td class="p-3 font-semibold text-slate-900">${escapeHtml(item.code)}</td>
            <td class="p-3 text-slate-700">${escapeHtml(item.name)}${item.department ? `<p class="text-xs text-slate-500">${escapeHtml(item.department)}</p>` : ''}</td>
            <td class="p-3 text-right"><button type="button" data-programme-action="toggle" data-id="${escapeHtml(item.id)}" class="px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-semibold hover:bg-slate-50">${item.isActive ? 'Deactivate' : 'Activate'}</button></td>
          </tr>`).join('') : `<tr><td class="p-3 text-slate-500" colspan="3">No programmes yet. Run academic_schema.sql or add one above.</td></tr>`;
      }
      if (yearsBody) {
        yearsBody.innerHTML = years.length ? years.map((item) => `
          <tr class="hover:bg-slate-50/60">
            <td class="p-3 font-semibold text-slate-900">${escapeHtml(item.label)}</td>
            <td class="p-3 text-slate-600 text-xs">${escapeHtml(item.startDate || '—')} – ${escapeHtml(item.endDate || '—')}</td>
            <td class="p-3 text-right"><button type="button" data-year-action="toggle" data-id="${escapeHtml(item.id)}" class="px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-semibold hover:bg-slate-50">${item.isActive ? 'Deactivate' : 'Activate'}</button></td>
          </tr>`).join('') : `<tr><td class="p-3 text-slate-500" colspan="3">No academic years yet.</td></tr>`;
      }
      if (levelsBody) {
        levelsBody.innerHTML = levels.length ? levels.map((item) => `
          <tr class="hover:bg-slate-50/60">
            <td class="p-3 font-semibold text-slate-900">${escapeHtml(item.code)}</td>
            <td class="p-3 text-slate-700">${escapeHtml(item.name)}</td>
            <td class="p-3 text-right"><button type="button" data-level-action="toggle" data-id="${escapeHtml(item.id)}" class="px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-semibold hover:bg-slate-50">${item.isActive ? 'Deactivate' : 'Activate'}</button></td>
          </tr>`).join('') : `<tr><td class="p-3 text-slate-500" colspan="3">No academic levels yet.</td></tr>`;
      }
      const programmeOptions = programmes.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.code)} — ${escapeHtml(item.name)}</option>`).join('');
      if (mappingSelect) mappingSelect.innerHTML = `<option value="">Select a programme</option>${programmeOptions}`;
      fillSelect(document.getElementById('record-programme'), programmes, 'id', (item) => `${item.code} — ${item.name}`, 'Programme (optional)');
      fillSelect(document.getElementById('enrol-programme'), programmes, 'id', (item) => `${item.code} — ${item.name}`, 'Programme');
      fillSelect(document.getElementById('enrol-year'), years, 'id', (item) => item.label, 'Academic year');
      fillSelect(document.getElementById('enrol-level'), levels, 'id', (item) => `${item.code} — ${item.name}`, 'Level');
      fillSelect(document.getElementById('enrol-student'), students.filter((p) => p.status === 'Approved'), 'id', (p) => `${p.fullname} (${p.regno || p.email})`, 'Select student');
    }

    async function renderProgrammeCourses() {
      if (!programmeCoursesBody) return;
      const programmeId = mappingSelect?.value;
      if (!programmeId) {
        if (programmeCoursesBody) programmeCoursesBody.innerHTML = `<tr><td class="p-3 text-slate-500" colspan="4">Select a programme.</td></tr>`;
        if (courseAssignList) courseAssignList.innerHTML = '';
        return;
      }
      programmeCourses = await getProgrammeCourses(programmeId).catch(() => []);
      if (courseAssignList) {
        courseAssignList.innerHTML = courses.length ? courses.map((course) => {
          const assigned = programmeCourses.some((item) => item.courseId === course.id);
          return `<button type="button" data-assign-course="${escapeHtml(course.id)}" class="px-3 py-1.5 rounded-lg border text-xs font-semibold ${assigned ? 'border-emerald-300 bg-emerald-50 text-emerald-700' : 'border-slate-300 text-slate-700 hover:bg-slate-50'}">${assigned ? '✓ ' : '+ '}${escapeHtml(course.code)}</button>`;
        }).join('') : `<span class="text-xs text-slate-500">No courses available. Add courses in the Courses tab.</span>`;
      }
      programmeCoursesBody.innerHTML = programmeCourses.length ? programmeCourses.map((item) => `
        <tr class="hover:bg-slate-50/60">
          <td class="p-3 font-semibold text-slate-900">${escapeHtml(item.code)}</td>
          <td class="p-3 text-slate-700">${escapeHtml(item.name)}</td>
          <td class="p-3 text-slate-600">${escapeHtml(item.department || '—')}</td>
          <td class="p-3 text-right"><button type="button" data-remove-programme-course="${escapeHtml(item.courseId)}" class="px-2.5 py-1 rounded-lg border border-rose-300 text-rose-700 text-xs font-semibold hover:bg-rose-50">Remove</button></td>
        </tr>`).join('') : `<tr><td class="p-3 text-slate-500" colspan="4">No courses assigned to this programme.</td></tr>`;
    }

    function renderRecords() {
      if (!recordsBody) return;
      const term = String(recordSearch?.value || '').trim().toLowerCase();
      const list = studentRecords.filter((item) => !term || item.regno.toLowerCase().includes(term) || item.fullname.toLowerCase().includes(term));
      setText('records-count', String(studentRecords.length));
      recordsBody.innerHTML = list.length ? list.map((item) => `
        <tr class="hover:bg-slate-50/60">
          <td class="p-4 font-semibold text-slate-900">${escapeHtml(item.regno)}</td>
          <td class="p-4 text-slate-700">${escapeHtml(item.fullname)}</td>
          <td class="p-4 text-slate-600">${escapeHtml(item.programmeName || '—')}</td>
          <td class="p-4 text-slate-600">${escapeHtml(item.intakeYear || '—')}</td>
          <td class="p-4 text-slate-600">${escapeHtml(item.email || '—')}</td>
          <td class="p-4">${activeBadge(item.isActive)}</td>
          <td class="p-4 text-right"><button type="button" data-record-action="toggle" data-id="${escapeHtml(item.id)}" class="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50">${item.isActive ? 'Deactivate' : 'Activate'}</button></td>
        </tr>`).join('') : `<tr><td class="p-4 text-slate-500" colspan="7">${term ? 'No records match your search.' : 'No official records yet. Run academic_schema.sql or add one above.'}</td></tr>`;
    }

    function renderAcademicEnrolments() {
      if (!academicEnrolmentsBody) return;
      setText('academic-enrolment-count', String(studentEnrolments.length));
      academicEnrolmentsBody.innerHTML = studentEnrolments.length ? studentEnrolments.map((item) => {
        const assigned = enrolmentCourseMap.get(item.id) || [];
        const actions = item.status === 'Pending' ? `
          <div class="flex justify-end gap-2 flex-wrap mb-2">
            <button type="button" data-ae-action="approve" data-id="${escapeHtml(item.id)}" class="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700">Approve</button>
            <button type="button" data-ae-action="reject" data-id="${escapeHtml(item.id)}" class="px-3 py-1.5 rounded-lg border border-rose-300 text-rose-700 text-xs font-semibold hover:bg-rose-50">Reject</button>
          </div>` : '';
        const coursePicker = item.status === 'Approved' ? `
          <div class="flex gap-2 mt-2">
            <select data-ae-course="${escapeHtml(item.id)}" class="px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs min-w-[130px]"><option value="">Assign course…</option>${courses.filter((c) => c.isActive).map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.code)} — ${escapeHtml(c.name)}</option>`).join('')}</select>
            <button type="button" data-ae-action="assign" data-id="${escapeHtml(item.id)}" class="px-2.5 py-1 rounded-lg bg-cyan-600 text-white text-xs font-semibold hover:bg-cyan-700">Assign</button>
          </div>` : '';
        return `
          <tr class="hover:bg-slate-50/60 align-top">
            <td class="p-4"><span class="font-medium text-slate-900">${escapeHtml(item.studentName || 'Student')}</span><p class="text-xs text-slate-500">${escapeHtml(item.studentRegno || item.studentEmail || '')}</p></td>
            <td class="p-4 text-slate-700"><span class="font-medium">${escapeHtml(item.programmeName)}</span><p class="text-xs text-slate-500">${escapeHtml(item.academicYear || '—')} · ${escapeHtml(item.levelName || item.levelCode || '—')}${item.isCurrent ? ' · Current' : ''}</p></td>
            <td class="p-4">${statusBadge(item.status)}${item.reviewerComment ? `<p class="text-xs text-slate-500 mt-1">${escapeHtml(item.reviewerComment)}</p>` : ''}</td>
            <td class="p-4">
              ${assigned.length ? assigned.map((c) => `<div class="flex items-center gap-2 mb-1"><span class="text-xs text-slate-700">${escapeHtml(c.code)} — ${escapeHtml(c.name)}</span><button type="button" data-ae-action="unassign" data-id="${escapeHtml(item.id)}" data-course="${escapeHtml(c.courseId)}" class="text-rose-600 text-xs hover:underline">Remove</button></div>`).join('') : '<span class="text-xs text-slate-400">No courses assigned</span>'}
              ${coursePicker}
            </td>
            <td class="p-4 text-slate-500 text-xs">${escapeHtml(formatDate(item.createdAt))}</td>
            <td class="p-4 text-right">${actions}${item.status !== 'Pending' ? '<span class="text-xs text-slate-400">Reviewed</span>' : ''}</td>
          </tr>`;
      }).join('') : `<tr><td class="p-4 text-slate-500" colspan="6">No enrolments yet. Create one above, or run academic_schema.sql if the tables are missing.</td></tr>`;
    }

    function refreshAcademicViews() {
      const selectedProgramme = mappingSelect?.value || '';
      renderAcademicTables();
      if (mappingSelect && selectedProgramme) mappingSelect.value = selectedProgramme;
      renderRecords();
      renderAcademicEnrolments();
      renderProgrammeCourses();
      if (window.lucide?.createIcons) window.lucide.createIcons();
    }

    // Academic reference forms
    document.getElementById('programme-form')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      setBlockStatus(academicStatus, 'Adding programme…', 'info');
      const { data, error } = await adminCreateProgramme({
        code: document.getElementById('programme-code')?.value,
        name: document.getElementById('programme-name')?.value,
        department: document.getElementById('programme-department')?.value,
      });
      if (error) return setBlockStatus(academicStatus, error);
      programmes.push(data);
      programmes.sort((a, b) => a.code.localeCompare(b.code));
      event.target.reset();
      setBlockStatus(academicStatus, `Programme ${data.code} added.`, 'success');
      refreshAcademicViews();
    });

    document.getElementById('year-form')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      setBlockStatus(academicStatus, 'Adding academic year…', 'info');
      const { data, error } = await adminCreateAcademicYear({
        label: document.getElementById('year-label')?.value,
        startDate: document.getElementById('year-start')?.value,
        endDate: document.getElementById('year-end')?.value,
      });
      if (error) return setBlockStatus(academicStatus, error);
      years.unshift(data);
      event.target.reset();
      setBlockStatus(academicStatus, `Academic year ${data.label} added.`, 'success');
      refreshAcademicViews();
    });

    document.getElementById('level-form')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      setBlockStatus(academicStatus, 'Adding level…', 'info');
      const { data, error } = await adminCreateAcademicLevel({
        code: document.getElementById('level-code')?.value,
        name: document.getElementById('level-name')?.value,
        sortOrder: document.getElementById('level-sort')?.value,
      });
      if (error) return setBlockStatus(academicStatus, error);
      levels.push(data);
      levels.sort((a, b) => a.sortOrder - b.sortOrder);
      event.target.reset();
      setBlockStatus(academicStatus, `Level ${data.code} added.`, 'success');
      refreshAcademicViews();
    });

    programmesBody?.addEventListener('click', async (event) => {
      const button = event.target.closest('[data-programme-action]');
      if (!button) return;
      const item = programmes.find((p) => p.id === button.dataset.id);
      if (!item) return;
      const { data, error } = await adminSetProgrammeActive({ id: item.id, isActive: !item.isActive });
      if (error) return setBlockStatus(academicStatus, error);
      item.isActive = data.isActive;
      refreshAcademicViews();
    });
    yearsBody?.addEventListener('click', async (event) => {
      const button = event.target.closest('[data-year-action]');
      if (!button) return;
      const item = years.find((p) => p.id === button.dataset.id);
      if (!item) return;
      const { data, error } = await adminSetAcademicYearActive({ id: item.id, isActive: !item.isActive });
      if (error) return setBlockStatus(academicStatus, error);
      item.isActive = data.isActive;
      refreshAcademicViews();
    });
    levelsBody?.addEventListener('click', async (event) => {
      const button = event.target.closest('[data-level-action]');
      if (!button) return;
      const item = levels.find((p) => p.id === button.dataset.id);
      if (!item) return;
      const { data, error } = await adminSetAcademicLevelActive({ id: item.id, isActive: !item.isActive });
      if (error) return setBlockStatus(academicStatus, error);
      item.isActive = data.isActive;
      refreshAcademicViews();
    });

    mappingSelect?.addEventListener('change', renderProgrammeCourses);
    courseAssignList?.addEventListener('click', async (event) => {
      const button = event.target.closest('[data-assign-course]');
      if (!button || !mappingSelect.value) return;
      const { error } = await adminAssignCourseToProgramme({ programmeId: mappingSelect.value, courseId: button.dataset.assignCourse });
      if (error) return setBlockStatus(academicStatus, error);
      await renderProgrammeCourses();
    });
    programmeCoursesBody?.addEventListener('click', async (event) => {
      const button = event.target.closest('[data-remove-programme-course]');
      if (!button || !mappingSelect.value) return;
      const { error } = await adminRemoveCourseFromProgramme({ programmeId: mappingSelect.value, courseId: button.dataset.removeProgrammeCourse });
      if (error) return setBlockStatus(academicStatus, error);
      await renderProgrammeCourses();
    });

    // Official student records
    recordSearch?.addEventListener('input', renderRecords);
    recordForm?.addEventListener('submit', async (event) => {
      event.preventDefault();
      setBlockStatus(recordStatus, 'Adding record…', 'info');
      const { data, error } = await adminCreateStudentRecord({
        regno: document.getElementById('record-regno')?.value,
        fullname: document.getElementById('record-name')?.value,
        programmeId: document.getElementById('record-programme')?.value,
        intakeYear: document.getElementById('record-intake')?.value,
        email: document.getElementById('record-email')?.value,
      });
      if (error) return setBlockStatus(recordStatus, error);
      studentRecords.push(data);
      studentRecords.sort((a, b) => a.regno.localeCompare(b.regno));
      event.target.reset();
      setBlockStatus(recordStatus, `Official record for ${data.regno} added.`, 'success');
      refreshAcademicViews();
    });
    recordsBody?.addEventListener('click', async (event) => {
      const button = event.target.closest('[data-record-action]');
      if (!button) return;
      const item = studentRecords.find((p) => p.id === button.dataset.id);
      if (!item) return;
      const { data, error } = await adminSetStudentRecordActive({ id: item.id, isActive: !item.isActive });
      if (error) return setBlockStatus(recordStatus, error);
      item.isActive = data.isActive;
      refreshAcademicViews();
    });

    // Academic enrolments
    academicEnrolmentForm?.addEventListener('submit', async (event) => {
      event.preventDefault();
      setBlockStatus(academicEnrolmentStatus, 'Creating enrolment…', 'info');
      const { data, error } = await adminCreateStudentEnrolment({
        studentId: document.getElementById('enrol-student')?.value,
        programmeId: document.getElementById('enrol-programme')?.value,
        academicYearId: document.getElementById('enrol-year')?.value,
        levelId: document.getElementById('enrol-level')?.value,
      });
      if (error) return setBlockStatus(academicEnrolmentStatus, error);
      const chosenProgramme = programmes.find((p) => p.id === document.getElementById('enrol-programme')?.value);
      const chosenStudent = students.find((p) => p.id === document.getElementById('enrol-student')?.value);
      data.programmeName = chosenProgramme?.name || data.programmeName;
      data.programmeCode = chosenProgramme?.code || data.programmeCode;
      data.studentName = chosenStudent?.fullname || data.studentName;
      data.studentRegno = chosenStudent?.regno || data.studentRegno;
      studentEnrolments.unshift(data);
      enrolmentCourseMap.set(data.id, []);
      setBlockStatus(academicEnrolmentStatus, `Enrolment created for ${data.studentName || 'student'}.`, 'success');
      refreshAcademicViews();
    });
    academicEnrolmentsBody?.addEventListener('click', async (event) => {
      const button = event.target.closest('[data-ae-action]');
      if (!button) return;
      const id = button.dataset.id;
      const item = studentEnrolments.find((e) => e.id === id);
      if (!item) return;
      const action = button.dataset.aeAction;
      if (action === 'approve' || action === 'reject') {
        const note = action === 'reject'
          ? (prompt('Reason for rejection (required):') || '')
          : 'Verified by administrator.';
        if (action === 'reject' && !note.trim()) return setBlockStatus(academicEnrolmentStatus, 'A reason is required to reject an enrolment.');
        const { data, error } = await adminSetStudentEnrolmentStatus({ id, status: action === 'approve' ? 'Approved' : 'Rejected', comment: note });
        if (error) return setBlockStatus(academicEnrolmentStatus, error);
        item.status = data.status;
        item.isCurrent = data.isCurrent;
        item.reviewerComment = data.reviewerComment;
        item.verifiedAt = data.verifiedAt;
        studentEnrolments.forEach((other) => { if (other.id !== id) other.isCurrent = false; });
        setBlockStatus(academicEnrolmentStatus, `Enrolment ${action === 'approve' ? 'approved' : 'rejected'}.`, 'success');
        refreshAcademicViews();
        return;
      }
      if (action === 'assign') {
        const courseId = academicEnrolmentsBody.querySelector(`[data-ae-course="${id}"]`)?.value;
        if (!courseId) return setBlockStatus(academicEnrolmentStatus, 'Choose a course to assign.');
        const { data, error } = await adminAssignCourseToEnrolment({ enrolmentId: id, courseId });
        if (error) return setBlockStatus(academicEnrolmentStatus, error);
        const list = enrolmentCourseMap.get(id) || [];
        if (!list.some((c) => c.courseId === data.courseId)) list.push(data);
        enrolmentCourseMap.set(id, list);
        setBlockStatus(academicEnrolmentStatus, `Course ${data.code} assigned.`, 'success');
        refreshAcademicViews();
        return;
      }
      if (action === 'unassign') {
        const { error } = await adminRemoveCourseFromEnrolment({ enrolmentId: id, courseId: button.dataset.course });
        if (error) return setBlockStatus(academicEnrolmentStatus, error);
        enrolmentCourseMap.set(id, (enrolmentCourseMap.get(id) || []).filter((c) => c.courseId !== button.dataset.course));
        refreshAcademicViews();
      }
    });

    refreshAcademicViews();

    // -----------------------------------------------------------------------
    // Student verification & approval management
    // -----------------------------------------------------------------------
    const verificationBody = document.getElementById('verification-table-body');
    const verificationStatus = document.getElementById('verification-status');
    const verificationSearch = document.getElementById('verification-search');
    const verificationProgrammeFilter = document.getElementById('verification-programme-filter');
    const verificationYearFilter = document.getElementById('verification-year-filter');
    const verificationLevelFilter = document.getElementById('verification-level-filter');
    const verificationStatusFilter = document.getElementById('verification-status-filter');
    const verificationModal = document.getElementById('verification-modal');
    const verificationModalTitle = document.getElementById('verification-modal-title');
    const verificationModalBody = document.getElementById('verification-modal-body');
    const verificationModalSelects = document.getElementById('verification-modal-selects');
    const verificationModalReasonWrap = document.getElementById('verification-modal-reason-wrap');
    const verificationModalReason = document.getElementById('verification-modal-reason');
    const verificationModalConfirm = document.getElementById('verification-modal-confirm');
    const verificationModalCancel = document.getElementById('verification-modal-cancel');
    const verificationModalClose = document.getElementById('verification-modal-close');
    const verifyProgramme = document.getElementById('verify-programme');
    const verifyYear = document.getElementById('verify-year');
    const verifyLevel = document.getElementById('verify-level');

    const currentEnrolmentByStudent = new Map();
    studentEnrolments.forEach((item) => {
      const existing = currentEnrolmentByStudent.get(item.studentId);
      const newer = !existing
        || (item.isCurrent && !existing.isCurrent)
        || (item.isCurrent === existing.isCurrent && String(item.createdAt || '').localeCompare(String(existing.createdAt || '')) > 0);
      if (newer) currentEnrolmentByStudent.set(item.studentId, item);
    });
    const programmeById = new Map(programmes.map((item) => [item.id, item]));
    const yearById = new Map(years.map((item) => [item.id, item]));
    const levelById = new Map(levels.map((item) => [item.id, item]));
    const officialByRegno = new Map(studentRecords.map((item) => [String(item.regno || '').trim().toUpperCase(), item]));

    function academicYearIdFor(student) {
      const enrolment = currentEnrolmentByStudent.get(student.id);
      return student.verifiedAcademicYearId || enrolment?.academicYearId || '';
    }

    function programmeIdFor(student) {
      const enrolment = currentEnrolmentByStudent.get(student.id);
      const official = officialByRegno.get(String(student.regno || '').trim().toUpperCase());
      return student.verifiedProgrammeId || enrolment?.programmeId || official?.programmeId || '';
    }

    function enrichStudent(student) {
      const enrolment = currentEnrolmentByStudent.get(student.id);
      const official = officialByRegno.get(String(student.regno || '').trim().toUpperCase());
      const programme = programmeById.get(programmeIdFor(student));
      student.programmeName = programme?.name || student.programmeName || official?.programmeName || 'Not assigned';
      student.programmeCode = programme?.code || student.programmeCode || '';
      student.academicYear = yearById.get(student.verifiedAcademicYearId)?.label || enrolment?.academicYear || student.academicYear || '';
      student.levelName = levelById.get(student.verifiedLevelId)?.name || enrolment?.levelName || student.levelName || '';
      student.enrolmentStatus = enrolment?.status || student.enrolmentStatus || 'Not created';
      student.officialRecord = official || null;
      return student;
    }

    fillSelect(verificationProgrammeFilter, programmes, 'id', (item) => `${item.code} — ${item.name}`, 'All programmes');
    fillSelect(verificationYearFilter, years, 'id', (item) => item.label, 'All academic years');
    fillSelect(verificationLevelFilter, levels, 'id', (item) => `${item.code} — ${item.name}`, 'All academic levels');
    fillSelect(verifyProgramme, programmes, 'id', (item) => `${item.code} — ${item.name}`, 'Auto-detect');
    fillSelect(verifyYear, years, 'id', (item) => item.label, 'Current active year');
    fillSelect(verifyLevel, levels, 'id', (item) => `${item.code} — ${item.name}`, 'First active level');

    function getFilteredVerificationStudents() {
      const term = String(verificationSearch?.value || '').trim().toLowerCase();
      const programme = verificationProgrammeFilter?.value || '';
      const year = verificationYearFilter?.value || '';
      const level = verificationLevelFilter?.value || '';
      const statusFilter = verificationStatusFilter?.value || '';
      return students.filter((student) => {
        const haystack = `${student.fullname || ''} ${student.regno || ''} ${student.email || ''}`.toLowerCase();
        const matchesTerm = !term || haystack.includes(term);
        const matchesProgramme = !programme || programmeIdFor(student) === programme;
        const matchesYear = !year || academicYearIdFor(student) === year || String(student.academicYear || '') === year;
        const matchesLevel = !level || student.verifiedLevelId === level || (currentEnrolmentByStudent.get(student.id)?.levelId === level);
        const accountStatus = String(student.status || 'Pending');
        const verification = String(student.verificationStatus || 'Pending');
        const matchesStatus = !statusFilter
          || (statusFilter === 'Suspended' ? accountStatus === 'Suspended' : verification === statusFilter);
        return matchesTerm && matchesProgramme && matchesYear && matchesLevel && matchesStatus;
      });
    }

    function verificationDetailHtml(student) {
      const official = student.officialRecord;
      const fields = [
        ['Full name', student.fullname],
        ['Registration number', student.regno],
        ['Email address', student.email],
        ['Academic programme', student.programmeName],
        ['Academic year', student.academicYear || 'Not assigned'],
        ['Academic level', student.levelName || 'Not assigned'],
        ['Account registration date', formatDate(student.createdAt)],
        ['Verification status', student.verificationStatus || 'Pending'],
        ['Verification reason', student.verificationReason || student.verificationNote || '—'],
        ['Account status', student.status || 'Pending'],
        ['Enrolment status', student.enrolmentStatus],
        ['Official record', official ? `${official.fullname} (${official.regno}) — ${official.programmeName || 'No programme recorded'}` : 'No exact registration-number record found'],
      ];
      return `<dl class="grid grid-cols-1 sm:grid-cols-2 gap-3">${fields.map(([label, value]) => `
        <div class="p-3 rounded-lg bg-slate-50 border border-slate-100">
          <dt class="text-xs font-semibold uppercase tracking-wider text-slate-500">${escapeHtml(label)}</dt>
          <dd class="mt-1 text-sm text-slate-800 break-words">${escapeHtml(value || '—')}</dd>
        </div>`).join('')}</dl>`;
    }

    function renderVerification() {
      if (!verificationBody) return;
      const list = getFilteredVerificationStudents();
      setText('verification-showing', `Showing ${list.length} of ${students.length}`);
      verificationBody.innerHTML = list.length ? list.map((student) => {
        const accountStatus = String(student.status || 'Pending');
        const verification = String(student.verificationStatus || 'Pending');
        const actions = [
          `<button type="button" data-v-action="details" data-id="${escapeHtml(student.id)}" class="px-2.5 py-1 rounded-lg border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50">View Details</button>`,
          verification !== 'Verified' ? `<button type="button" data-v-action="verify" data-id="${escapeHtml(student.id)}" class="px-2.5 py-1 rounded-lg border border-cyan-300 text-cyan-700 text-xs font-semibold hover:bg-cyan-50">Verify</button>` : '',
          `<button type="button" data-v-action="approve" data-id="${escapeHtml(student.id)}" class="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700">Approve</button>`,
          `<button type="button" data-v-action="reject" data-id="${escapeHtml(student.id)}" class="px-2.5 py-1 rounded-lg border border-rose-300 text-rose-700 text-xs font-semibold hover:bg-rose-50">Reject</button>`,
          accountStatus !== 'Suspended' ? `<button type="button" data-v-action="suspend" data-id="${escapeHtml(student.id)}" class="px-2.5 py-1 rounded-lg border border-slate-400 text-slate-700 text-xs font-semibold hover:bg-slate-100">Suspend</button>` : '',
          (accountStatus === 'Suspended' || accountStatus === 'Rejected' || verification === 'Rejected') ? `<button type="button" data-v-action="reactivate" data-id="${escapeHtml(student.id)}" class="px-2.5 py-1 rounded-lg bg-cyan-600 text-white text-xs font-semibold hover:bg-cyan-700">Reactivate</button>` : '',
          `<button type="button" data-v-action="history" data-id="${escapeHtml(student.id)}" class="px-2.5 py-1 rounded-lg border border-indigo-300 text-indigo-700 text-xs font-semibold hover:bg-indigo-50">View History</button>`,
        ].join('');
        return `
          <tr class="hover:bg-slate-50/60 align-top">
            <td class="p-4"><div class="flex items-center gap-3"><div class="w-8 h-8 rounded-full bg-slate-200 text-slate-700 flex items-center justify-center text-xs font-semibold shrink-0">${escapeHtml(getInitials(student.fullname || student.email))}</div><span class="font-medium text-slate-900">${escapeHtml(student.fullname || '—')}</span></div></td>
            <td class="p-4 text-slate-600">${escapeHtml(student.regno || '—')}</td>
            <td class="p-4 text-slate-600">${escapeHtml(student.email || '—')}</td>
            <td class="p-4 text-slate-700">${escapeHtml(student.programmeName || 'Not assigned')}</td>
            <td class="p-4 text-slate-600">${escapeHtml(student.academicYear || '—')}</td>
            <td class="p-4 text-slate-600">${escapeHtml(student.levelName || '—')}</td>
            <td class="p-4 text-slate-500 text-xs">${escapeHtml(formatDate(student.createdAt))}</td>
            <td class="p-4">${statusBadge(verification)}${verification === 'Rejected' && student.verificationReason ? `<p class="text-xs text-rose-600 mt-1">${escapeHtml(student.verificationReason)}</p>` : ''}</td>
            <td class="p-4">${statusBadge(accountStatus)}</td>
            <td class="p-4">${statusBadge(student.enrolmentStatus || 'Pending', student.enrolmentStatus || 'Not created')}</td>
            <td class="p-4 text-right"><div class="flex justify-end gap-1.5 flex-wrap">${actions}</div></td>
          </tr>`;
      }).join('') : `<tr><td class="p-4 text-slate-500" colspan="11">No students match these filters.</td></tr>`;
    }

    function refreshVerification() {
      students.forEach(enrichStudent);
      setText('verification-pending-count', String(students.filter((p) => String(p.verificationStatus || 'Pending') === 'Pending' && String(p.status || '') !== 'Suspended').length));
      setText('verification-approved-count', String(students.filter((p) => String(p.verificationStatus || '') === 'Verified' && String(p.status || '') === 'Approved').length));
      setText('verification-rejected-count', String(students.filter((p) => String(p.verificationStatus || '') === 'Rejected' || String(p.status || '') === 'Rejected').length));
      setText('verification-suspended-count', String(students.filter((p) => String(p.status || '') === 'Suspended').length));
      renderVerification();
    }

    let verificationAction = null;
    function openVerificationModal({ title, bodyHtml, action = null, showSelects = false, showReason = false, confirmLabel = 'Confirm' }) {
      verificationAction = action;
      if (verificationModalTitle) verificationModalTitle.textContent = title;
      if (verificationModalBody) verificationModalBody.innerHTML = bodyHtml;
      if (verificationModalSelects) verificationModalSelects.classList.toggle('hidden', !showSelects);
      if (verificationModalReasonWrap) verificationModalReasonWrap.classList.toggle('hidden', !showReason);
      if (verificationModalReason) verificationModalReason.value = '';
      if (verificationModalConfirm) verificationModalConfirm.textContent = confirmLabel;
      if (verificationModal) {
        verificationModal.classList.remove('hidden');
        verificationModal.classList.add('flex');
      }
    }

    function closeVerificationModal() {
      verificationAction = null;
      if (verificationModal) {
        verificationModal.classList.add('hidden');
        verificationModal.classList.remove('flex');
      }
    }

    async function handleVerificationAction(button) {
      const student = students.find((p) => p.id === button.dataset.id);
      if (!student) return;
      const action = button.dataset.vAction;
      enrichStudent(student);

      if (action === 'details') {
        openVerificationModal({
          title: `Student details — ${student.fullname}`,
          bodyHtml: verificationDetailHtml(student),
          action: { kind: 'dismiss', studentId: student.id },
          confirmLabel: 'Close',
        });
        adminLogVerificationView({ studentId: student.id, action: 'ViewDetails' }).catch(() => {});
        return;
      }

      if (action === 'history') {
        const actions = await getVerificationActions(student.id).catch(() => []);
        const body = actions.length ? `<div class="space-y-2">${actions.map((item) => `
          <div class="p-3 rounded-lg border border-slate-200 bg-slate-50">
            <div class="flex items-center justify-between gap-3"><span class="font-semibold text-slate-800">${escapeHtml(item.action)}</span><span class="text-xs text-slate-500">${escapeHtml(formatDate(String(item.createdAt || '').slice(0,10)))} ${escapeHtml(String(item.createdAt || '').slice(11,16))}</span></div>
            <p class="text-xs text-slate-600 mt-1">By ${escapeHtml(item.adminName || 'Administrator')}</p>
            ${(item.previousStatus || item.newStatus) ? `<p class="text-xs text-slate-600 mt-1"><span class="font-medium">Status:</span> ${escapeHtml(item.previousStatus || '—')} → ${escapeHtml(item.newStatus || '—')}</p>` : ''}
            ${item.reason ? `<p class="text-sm text-slate-700 mt-1"><span class="font-medium">Reason/comment:</span> ${escapeHtml(item.reason)}</p>` : ''}
          </div>`).join('')}</div>` : '<div class="p-4 rounded-lg bg-slate-50 text-slate-500">No administrative actions recorded yet.</div>';
        openVerificationModal({
          title: `Verification history — ${student.fullname}`,
          bodyHtml: body,
          action: { kind: 'dismiss', studentId: student.id },
          confirmLabel: 'Close',
        });
        adminLogVerificationView({ studentId: student.id, action: 'ViewHistory' }).catch(() => {});
        return;
      }

      if (action === 'verify') {
        const official = await lookupStudentRecord({ regno: student.regno, fullname: student.fullname }).catch(() => ({ found: false }));
        const matchedProgramme = programmes.find((p) => p.name === official.programme_name || p.code === official.programme_name);
        if (verifyProgramme) verifyProgramme.value = student.verifiedProgrammeId || student.officialRecord?.programmeId || matchedProgramme?.id || '';
        if (verifyYear) verifyYear.value = academicYearIdFor(student);
        if (verifyLevel) verifyLevel.value = levelById.has(student.verifiedLevelId) ? student.verifiedLevelId : '';
        const matchNotice = official.found
          ? `<div class="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm"><i data-lucide="circle-check" class="inline w-4 h-4 mr-1"></i> Official record matched: ${escapeHtml(official.full_name || student.fullname)} (${escapeHtml(official.registration_number || student.regno)}) — ${escapeHtml(official.programme_name || 'programme not specified')}.</div>`
          : `<div class="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm"><i data-lucide="triangle-alert" class="inline w-4 h-4 mr-1"></i> No official record matched this name and registration number. Confirm the details before verifying.</div>`;
        openVerificationModal({
          title: `Verify student — ${student.fullname}`,
          bodyHtml: `${matchNotice}<div class="mt-4">${verificationDetailHtml(student)}</div><p class="text-xs text-slate-500 mt-4">You can confirm or override the programme, academic year and level before completing verification.</p>`,
          action: { kind: 'verify', studentId: student.id },
          showSelects: true,
          showReason: true,
          confirmLabel: 'Verify student',
        });
        if (window.lucide?.createIcons) window.lucide.createIcons();
        return;
      }

      const configs = {
        approve: {
          title: `Approve account — ${student.fullname}`,
          body: `<p class="text-sm text-slate-700">Approve this student's account? The account is only activated after verification against official records. This action is recorded in the audit history.</p><div class="mt-3">${verificationDetailHtml(student)}</div>`,
          label: 'Approve account',
          needsReason: false,
        },
        reject: {
          title: `Reject verification — ${student.fullname}`,
          body: `<p class="text-sm text-slate-700">Reject this student's verification request? A reason is required and will be shown to the student and recorded in the audit history.</p><div class="mt-3">${verificationDetailHtml(student)}</div>`,
          label: 'Reject verification',
          needsReason: true,
        },
        suspend: {
          title: `Suspend account — ${student.fullname}`,
          body: `<p class="text-sm text-slate-700">Temporarily suspend this student? Protected features will be blocked, but student records, enrolments and logbook entries are preserved. A reason is required.</p><div class="mt-3">${verificationDetailHtml(student)}</div>`,
          label: 'Suspend account',
          needsReason: true,
        },
        reactivate: {
          title: `Reactivate account — ${student.fullname}`,
          body: `<p class="text-sm text-slate-700">Restore this student's access? This action is recorded in the audit history. If verification was rejected, the student will be returned to pending verification.</p><div class="mt-3">${verificationDetailHtml(student)}</div>`,
          label: 'Reactivate account',
          needsReason: false,
        },
      };
      const config = configs[action];
      if (!config) return;
      openVerificationModal({
        title: config.title,
        bodyHtml: config.body,
        action: { kind: action, studentId: student.id },
        showReason: true,
        confirmLabel: config.label,
      });
    }

    async function confirmVerificationAction() {
      const state = verificationAction;
      if (!state) return;
      if (state.kind === 'dismiss') {
        closeVerificationModal();
        return;
      }
      const student = students.find((p) => p.id === state.studentId);
      if (!student) return;
      const reason = String(verificationModalReason?.value || '').trim();
      setBlockStatus(verificationStatus, 'Processing…', 'info');
      try {
        if (state.kind === 'verify') {
          const { data, error } = await adminVerifyStudent({
            studentId: student.id,
            programmeId: verifyProgramme?.value || null,
            academicYearId: verifyYear?.value || null,
            levelId: verifyLevel?.value || null,
            reason,
          });
          if (error) throw new Error(error);
          Object.assign(student, data);
          setBlockStatus(verificationStatus, `${student.fullname} verified against the official student records.`, 'success');
        } else if (state.kind === 'approve') {
          if (String(student.verificationStatus || 'Pending') !== 'Approved' && String(student.verificationStatus || 'Pending') !== 'Verified') {
            throw new Error('Verify this student against official records before approving the account.');
          }
          const { data, error } = await adminSetAccountStatus({
            userId: student.id,
            status: 'Approved',
            note: reason || 'Approved after verification.',
          });
          if (error) throw new Error(error);
          Object.assign(student, data);
          setBlockStatus(verificationStatus, `${student.fullname} approved. Full access is now available.`, 'success');
        } else if (state.kind === 'reject') {
          if (!reason) throw new Error('A reason is required to reject a verification request.');
          const verificationResult = await adminSetVerificationStatus({ studentId: student.id, status: 'Rejected', reason });
          if (verificationResult.error) throw new Error(verificationResult.error);
          const accountResult = await adminSetAccountStatus({ userId: student.id, status: 'Rejected', note: reason });
          if (accountResult.error) throw new Error(accountResult.error);
          Object.assign(student, accountResult.data);
          student.verificationStatus = 'Rejected';
          student.verificationReason = reason;
          setBlockStatus(verificationStatus, `${student.fullname} rejected. The reason has been recorded.`, 'success');
        } else if (state.kind === 'suspend') {
          if (!reason) throw new Error('A reason is required to suspend an account.');
          const { data, error } = await adminSetAccountStatus({
            userId: student.id,
            status: 'Suspended',
            note: reason,
          });
          if (error) throw new Error(error);
          Object.assign(student, data);
          setBlockStatus(verificationStatus, `${student.fullname} suspended. Student records and logbooks were preserved.`, 'success');
        } else if (state.kind === 'reactivate') {
          const { data, error } = await adminReactivateStudent({ studentId: student.id, reason });
          if (error) throw new Error(error);
          Object.assign(student, data);
          if (String(student.verificationStatus || '') === 'Rejected') {
            const reset = await adminSetVerificationStatus({
              studentId: student.id,
              status: 'Pending',
              reason: reason || 'Account reactivated; awaiting re-verification.',
            });
            if (reset.error) throw new Error(reset.error);
            Object.assign(student, reset.data);
            student.verificationStatus = 'Pending';
            student.verificationReason = '';
          }
          setBlockStatus(verificationStatus, `${student.fullname} reactivated.`, 'success');
        }
        closeVerificationModal();
        refreshVerification();
      } catch (error) {
        setBlockStatus(verificationStatus, error.message || 'Unable to complete this action.');
      }
    }

    verificationBody?.addEventListener('click', async (event) => {
      const button = event.target.closest('[data-v-action]');
      if (!button) return;
      button.disabled = true;
      try {
        await handleVerificationAction(button);
      } catch (error) {
        setBlockStatus(verificationStatus, error.message || 'Unable to open this action.');
      } finally {
        button.disabled = false;
      }
    });
    verificationSearch?.addEventListener('input', renderVerification);
    verificationProgrammeFilter?.addEventListener('change', renderVerification);
    verificationYearFilter?.addEventListener('change', renderVerification);
    verificationStatusFilter?.addEventListener('change', renderVerification);
    verificationModalConfirm?.addEventListener('click', confirmVerificationAction);
    verificationModalCancel?.addEventListener('click', closeVerificationModal);
    verificationModalClose?.addEventListener('click', closeVerificationModal);
    verificationModal?.addEventListener('click', (event) => {
      if (event.target === verificationModal) closeVerificationModal();
    });
    refreshVerification();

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
