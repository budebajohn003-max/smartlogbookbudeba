import {
  getCurrentUser,
  logoutUser,
  getPendingLogbooks,
  getAllLogbooks,
  fetchLogbookStats,
  getLandingPage,
  escapeHtml,
  formatDate,
  getInitials,
} from './logbook_service.js';

const currentUser = await getCurrentUser();
if (!currentUser) {
  window.location.replace('index.html');
} else if (currentUser.role !== 'supervisor') {
  window.location.replace(getLandingPage(currentUser));
} else {
  bindLogout();
  renderUserIdentity(currentUser);
  renderSupervisorDashboard(currentUser);
}

function bindLogout() {
  document.querySelectorAll('#logoutBtn, [data-logout]').forEach((button) => {
    button.addEventListener('click', async (event) => {
      event.preventDefault();
      const original = button.textContent;
      button.textContent = 'Logging out...';
      button.setAttribute('aria-busy', 'true');
      try { await logoutUser(); } finally { window.location.href = 'index.html'; button.textContent = original; button.removeAttribute('aria-busy'); }
    });
  });
}

function renderUserIdentity(user) {
  document.querySelectorAll('[data-user-name], .user-name').forEach((el) => { el.textContent = user.fullname || user.email || 'User'; });
  document.querySelectorAll('[data-user-role]').forEach((el) => { el.textContent = user.role; });
  document.querySelectorAll('[data-user-avatar], .avatar').forEach((el) => { el.textContent = getInitials(user.fullname || user.email); });
}

function statusPillAmber(status) {
  const normalized = String(status || 'Pending').toLowerCase();
  const cls = normalized === 'approved' ? 'bg-emerald-100 text-emerald-700' : normalized === 'rejected' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800';
  return `<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${cls}">${escapeHtml(status || 'Pending')}</span>`;
}

function daysBetween(dateValue) {
  if (!dateValue) return null;
  const date = new Date(`${String(dateValue).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(0, Math.floor((today - date) / (1000 * 60 * 60 * 24)));
}

function formatWaiting(days) {
  if (days === null) return '—';
  if (days === 0) return 'Today';
  if (days === 1) return '1 day';
  return `${days} days`;
}

function showError(target, message) {
  if (!target) return;
  target.innerHTML = `<div class="p-4 bg-red-50 border border-red-200 text-red-700 rounded-lg">${escapeHtml(message)}</div>`;
}

async function renderSupervisorDashboard(user) {
  const statsTarget = document.getElementById('supervisor-stats');
  const tableBody = document.getElementById('pending-table-body');
  const focusText = document.getElementById('supervisor-focus-text');
  const studentLoadTarget = document.getElementById('supervisor-student-load');
  const reviewedBody = document.getElementById('supervisor-reviewed-body');
  try {
    const [pendingEntries, stats, allLogbooks] = await Promise.all([getPendingLogbooks(), fetchLogbookStats({}), getAllLogbooks({ limit: 200 })]);
    const myReviewed = allLogbooks
      .filter((entry) => entry.reviewedBy === user.id && entry.status !== 'Pending')
      .sort((a, b) => String(b.reviewedAt || b.date || '').localeCompare(String(a.reviewedAt || a.date || '')));
    const myApproved = myReviewed.filter((e) => e.status === 'Approved').length;
    const myRejected = myReviewed.filter((e) => e.status === 'Rejected').length;
    const myReviewedCount = myReviewed.length;
    const myApprovalRate = myReviewedCount ? Math.round((myApproved / myReviewedCount) * 100) : 0;
    const pendingOldestFirst = [...pendingEntries].sort((a, b) => String(a.date || a.created_at || '').localeCompare(String(b.date || b.created_at || '')));

    if (focusText) {
      if (pendingEntries.length === 0) focusText.textContent = myReviewedCount > 0 ? `No pending submissions right now. You've reviewed ${myReviewedCount} ${myReviewedCount === 1 ? 'entry' : 'entries'} so far.` : 'No pending submissions right now. You are all caught up.';
      else { const wait = daysBetween(pendingOldestFirst[0]?.date || pendingOldestFirst[0]?.created_at); focusText.textContent = `${pendingEntries.length} ${pendingEntries.length === 1 ? 'submission needs' : 'submissions need'} your review. Oldest has been waiting ${formatWaiting(wait).toLowerCase()}.`; }
    }

    if (statsTarget) {
      const studentsWaiting = new Set(pendingEntries.map((e) => e.userId || e.studentName)).size;
      statsTarget.innerHTML = `
        <div class="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between"><div><p class="text-xs font-semibold text-slate-500 uppercase tracking-wider">Awaiting my review</p><p class="text-3xl font-bold text-amber-600 mt-1">${pendingEntries.length}</p><p class="text-xs text-slate-500 mt-1">Pending submissions in queue</p></div><div class="p-3 bg-amber-50 text-amber-600 rounded-lg"><i class="fa-solid fa-inbox text-2xl"></i></div></div>
        <div class="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between"><div><p class="text-xs font-semibold text-slate-500 uppercase tracking-wider">Reviewed by me</p><p class="text-3xl font-bold text-slate-900 mt-1">${myReviewedCount}</p><p class="text-xs text-slate-500 mt-1">${myApproved} approved, ${myRejected} rejected</p></div><div class="p-3 bg-emerald-50 text-emerald-600 rounded-lg"><i class="fa-solid fa-clipboard-check text-2xl"></i></div></div>
        <div class="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between"><div><p class="text-xs font-semibold text-slate-500 uppercase tracking-wider">My approval rate</p><p class="text-3xl font-bold text-slate-900 mt-1">${myApprovalRate}%</p><p class="text-xs text-slate-500 mt-1">Based on your decisions</p></div><div class="p-3 bg-sky-50 text-sky-600 rounded-lg"><i class="fa-solid fa-percent text-2xl"></i></div></div>
        <div class="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between"><div><p class="text-xs font-semibold text-slate-500 uppercase tracking-wider">Students waiting</p><p class="text-3xl font-bold text-slate-900 mt-1">${studentsWaiting}</p><p class="text-xs text-slate-500 mt-1">Need your feedback</p></div><div class="p-3 bg-violet-50 text-violet-600 rounded-lg"><i class="fa-solid fa-user-clock text-2xl"></i></div></div>`;
    }

    if (tableBody) {
      const queue = pendingOldestFirst.slice(0, 8);
      tableBody.innerHTML = queue.length ? queue.map((entry) => {
        const waitDays = daysBetween(entry.date || entry.created_at);
        const waitClass = waitDays !== null && waitDays >= 3 ? 'text-rose-600 font-medium' : 'text-slate-600';
        return `<tr class="hover:bg-amber-50/40 transition-colors"><td class="px-6 py-4 font-medium text-slate-900">${escapeHtml(entry.studentName)}</td><td class="px-6 py-4 text-slate-600">${escapeHtml(formatDate(entry.date))}</td><td class="px-6 py-4 text-slate-600">${escapeHtml((entry.activities || '').slice(0, 55))}${(entry.activities || '').length > 55 ? '…' : ''}</td><td class="px-6 py-4 ${waitClass}">${escapeHtml(formatWaiting(waitDays))}</td><td class="px-6 py-4 text-right"><a href="supervisor.html?view=review&id=${encodeURIComponent(entry.id)}" class="inline-flex items-center gap-1.5 bg-amber-500 hover:bg-amber-600 text-white text-xs px-3 py-1.5 rounded-md font-semibold">Review <i class="fa-solid fa-arrow-right" aria-hidden="true"></i></a></td></tr>`;
      }).join('') : '<tr><td class="px-6 py-8 text-slate-500 text-center" colspan="5"><span class="inline-flex items-center gap-2"><i class="fa-solid fa-circle-check text-emerald-500"></i> No pending logbooks. You are all caught up.</span></td></tr>';
    }

    if (studentLoadTarget) {
      const counts = pendingEntries.reduce((acc, entry) => { const key = entry.studentName || 'Unknown student'; acc[key] = (acc[key] || 0) + 1; return acc; }, {});
      const ranked = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 6);
      const max = ranked[0]?.[1] || 1;
      studentLoadTarget.innerHTML = ranked.length ? ranked.map(([name, count]) => `<div><div class="flex items-center justify-between text-sm mb-1"><span class="font-medium text-slate-700 truncate pr-3">${escapeHtml(name)}</span><span class="text-slate-500 shrink-0">${count} pending</span></div><div class="h-2 bg-slate-100 rounded-full overflow-hidden"><div class="h-full bg-amber-400 rounded-full" style="width:${Math.round((count / max) * 100)}%"></div></div></div>`).join('') : '<div class="text-sm text-slate-500 py-4 text-center">No students are waiting for review.</div>';
    }

    if (reviewedBody) {
      const recentReviewed = myReviewed.slice(0, 6);
      reviewedBody.innerHTML = recentReviewed.length ? recentReviewed.map((entry) => `<tr class="hover:bg-slate-50 transition-colors"><td class="px-6 py-4 font-medium text-slate-900">${escapeHtml(entry.studentName)}</td><td class="px-6 py-4 text-slate-600">${escapeHtml(formatDate(entry.date))}</td><td class="px-6 py-4">${statusPillAmber(entry.status)}</td><td class="px-6 py-4 text-slate-600">${escapeHtml((entry.reviewer_comment || '—').slice(0, 60))}${(entry.reviewer_comment || '').length > 60 ? '…' : ''}</td><td class="px-6 py-4 text-right"><a href="supervisor.html?view=review&id=${encodeURIComponent(entry.id)}" class="text-amber-700 hover:text-amber-900 font-medium text-sm">View</a></td></tr>`).join('') : '<tr><td class="px-6 py-8 text-slate-500 text-center" colspan="5">You have not reviewed any logbooks yet. Start with the pending queue above.</td></tr>';
    }

    const pendingBadge = document.getElementById('pending-count-badge');
    if (pendingBadge) pendingBadge.textContent = String(pendingEntries.length);
    void stats;
  } catch (error) {
    console.error('Unable to load supervisor dashboard:', error);
    showError(statsTarget, 'Unable to load supervisor dashboard data. Please refresh.');
    if (tableBody) tableBody.innerHTML = '<tr><td class="px-6 py-6 text-red-600" colspan="5">Unable to load pending logbooks.</td></tr>';
    if (reviewedBody) reviewedBody.innerHTML = '<tr><td class="px-6 py-6 text-red-600" colspan="5">Unable to load reviewed logbooks.</td></tr>';
  }
}
