import {
  getCurrentUser,
  logoutUser,
  getMyLogbooks,
  getPendingLogbooks,
  getAllLogbooks,
  fetchLogbookStats,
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

function statusPillAmber(status) {
  const normalized = String(status || 'Pending').toLowerCase();
  const cls = normalized === 'approved'
    ? 'bg-emerald-100 text-emerald-700'
    : normalized === 'rejected'
      ? 'bg-rose-100 text-rose-700'
      : 'bg-amber-100 text-amber-800';
  return `<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${cls}">${escapeHtml(status || 'Pending')}</span>`;
}

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value;
}

function showError(target, message) {
  if (!target) return;
  target.innerHTML = `<div class="error-state" role="alert">${escapeHtml(message)}</div>`;
}

function daysBetween(dateValue) {
  if (!dateValue) return null;
  const date = new Date(`${String(dateValue).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffMs = today - date;
  return Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
}

function formatWaiting(days) {
  if (days === null) return '—';
  if (days === 0) return 'Today';
  if (days === 1) return '1 day';
  return `${days} days`;
}

async function renderStudentDashboard(user) {
  const statsTarget = document.getElementById('student-stats') || document.querySelector('.stats-cards');
  const recentTarget = document.getElementById('student-recent');
  const actionTarget = document.getElementById('student-action-panel');
  const progressTarget = document.getElementById('student-progress-panel');
  const greeting = document.getElementById('student-greeting');
  const focusText = document.getElementById('student-focus-text');

  const firstName = (user.fullname || 'Student').trim().split(/\s+/)[0] || 'Student';
  if (greeting) greeting.textContent = `Welcome back, ${firstName}`;

  try {
    const myLogbooks = await getMyLogbooks(user.id);
    const total = myLogbooks.length;
    const approved = myLogbooks.filter((entry) => entry.status === 'Approved').length;
    const pending = myLogbooks.filter((entry) => entry.status === 'Pending').length;
    const rejected = myLogbooks.filter((entry) => entry.status === 'Rejected').length;
    const approvalRate = total ? Math.round((approved / total) * 100) : 0;
    const latest = myLogbooks[0] || null;
    const rejectedWithFeedback = myLogbooks.filter((entry) => entry.status === 'Rejected').slice(0, 3);

    if (focusText) {
      if (total === 0) {
        focusText.textContent = "You haven't submitted any logbooks yet. Start by recording today's practical training activity.";
      } else if (rejected > 0) {
        focusText.textContent = `You have ${rejected} rejected ${rejected === 1 ? 'entry' : 'entries'} with feedback to review. Fix the issues and keep your record up to date.`;
      } else if (pending > 0) {
        focusText.textContent = `You have ${pending} ${pending === 1 ? 'entry' : 'entries'} waiting for supervisor review. Your latest submission was ${formatDate(latest?.date)}.`;
      } else {
        focusText.textContent = 'Great work — all your submitted logbooks have been approved.';
      }
    }

    if (statsTarget) {
      statsTarget.innerHTML = `
        <article class="card"><div class="card-icon-wrap blue"><i class="fa-solid fa-book-bookmark" aria-hidden="true"></i></div><div><h3>${total}</h3><p>My total entries</p></div></article>
        <article class="card"><div class="card-icon-wrap amber"><i class="fa-solid fa-hourglass-half" aria-hidden="true"></i></div><div><h3>${pending}</h3><p>Awaiting review</p></div></article>
        <article class="card"><div class="card-icon-wrap green"><i class="fa-solid fa-circle-check" aria-hidden="true"></i></div><div><h3>${approved}</h3><p>Approved entries</p></div></article>
        <article class="card"><div class="card-icon-wrap rose"><i class="fa-solid fa-circle-xmark" aria-hidden="true"></i></div><div><h3>${rejected}</h3><p>Needs revision</p></div></article>
      `;
    }

    if (actionTarget) {
      const items = rejectedWithFeedback.length ? rejectedWithFeedback.map((entry) => `
        <li class="attention-item">
          <div class="attention-meta">
            <span class="attention-date">${escapeHtml(formatDate(entry.date))}</span>
            ${statusPill(entry.status)}
          </div>
          <p class="attention-text">${escapeHtml((entry.activities || 'Logbook entry').slice(0, 90))}${(entry.activities || '').length > 90 ? '…' : ''}</p>
          <p class="attention-feedback"><i class="fa-solid fa-comment-dots" aria-hidden="true"></i> ${escapeHtml(entry.reviewer_comment || 'Reviewer left no comment.')}</p>
        </li>`).join('') : `<div class="empty-state compact"><i class="fa-solid fa-circle-check" aria-hidden="true"></i><p>${pending > 0 ? 'No rejected entries. Your pending submissions are waiting for review.' : 'No action needed right now. Keep logging your daily activities.'}</p></div>`;

      actionTarget.innerHTML = `
        <div class="panel-header">
          <div>
            <h3><i class="fa-solid fa-triangle-exclamation text-amber" aria-hidden="true"></i> Needs your attention</h3>
            <p class="panel-sub">Rejected entries with supervisor feedback that you may need to act on.</p>
          </div>
        </div>
        ${rejectedWithFeedback.length ? `<ul class="attention-list">${items}</ul>` : items}
      `;
    }

    if (progressTarget) {
      const pct = (count) => (total ? Math.round((count / total) * 100) : 0);
      const approvedPct = pct(approved);
      const pendingPct = pct(pending);
      const rejectedPct = pct(rejected);
      progressTarget.innerHTML = `
        <div class="panel-header">
          <div>
            <h3><i class="fa-solid fa-chart-simple text-blue" aria-hidden="true"></i> My progress</h3>
            <p class="panel-sub">A quick view of your submission outcomes.</p>
          </div>
          <span class="metric-badge">${approvalRate}% approved</span>
        </div>
        <div class="progress-stack">
          <div class="progress-row"><div class="progress-label"><span>Approved</span><span>${approved}/${total || 0}</span></div><div class="progress-track"><div class="progress-fill green" style="width:${approvedPct}%"></div></div></div>
          <div class="progress-row"><div class="progress-label"><span>Pending</span><span>${pending}/${total || 0}</span></div><div class="progress-track"><div class="progress-fill amber" style="width:${pendingPct}%"></div></div></div>
          <div class="progress-row"><div class="progress-label"><span>Rejected</span><span>${rejected}/${total || 0}</span></div><div class="progress-track"><div class="progress-fill rose" style="width:${rejectedPct}%"></div></div></div>
        </div>
        <div class="progress-note">
          <p><strong>Last submission:</strong> ${latest ? escapeHtml(formatDate(latest.date)) : 'No submissions yet'}</p>
          <p><strong>Latest status:</strong> ${latest ? statusPill(latest.status) : '<span class="muted">—</span>'}</p>
        </div>
      `;
    }

    if (recentTarget) {
      const recent = myLogbooks.slice(0, 5);
      recentTarget.innerHTML = recent.length ? `
        <div class="panel">
          <div class="panel-header">
            <div>
              <h3>My recent logbooks</h3>
              <p class="panel-sub">Your latest submissions and their review status.</p>
            </div>
            <a class="panel-link" href="my_logbooks.html">View all</a>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Date</th><th>Activities</th><th>Status</th><th>Feedback</th></tr></thead>
              <tbody>
                ${recent.map((entry) => `
                  <tr>
                    <td>${escapeHtml(formatDate(entry.date))}</td>
                    <td>${escapeHtml((entry.activities || '—').slice(0, 70))}${(entry.activities || '').length > 70 ? '…' : ''}</td>
                    <td>${statusPill(entry.status)}</td>
                    <td class="muted">${escapeHtml(entry.reviewer_comment || 'No feedback yet')}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>` : `<div class="panel"><div class="empty-state">No logbooks yet. <a class="btn-link" href="add_logbook_page.html">Create your first logbook</a>.</div></div>`;
    }

    setText('stat-total', String(total));
    setText('stat-approved', String(approved));
    setText('stat-pending', String(pending));
    setText('stat-rejected', String(rejected));
  } catch (error) {
    console.error('Unable to load student dashboard:', error);
    showError(statsTarget, 'Unable to load your dashboard data. Please refresh.');
  }
}

async function renderSupervisorDashboard(user) {
  const statsTarget = document.getElementById('supervisor-stats') || document.querySelector('[data-supervisor-stats]');
  const tableBody = document.getElementById('pending-table-body') || document.querySelector('tbody[data-pending-body]');
  const focusText = document.getElementById('supervisor-focus-text');
  const studentLoadTarget = document.getElementById('supervisor-student-load');
  const reviewedBody = document.getElementById('supervisor-reviewed-body');
  try {
    const [pendingEntries, stats, allLogbooks] = await Promise.all([
      getPendingLogbooks(),
      fetchLogbookStats({}),
      getAllLogbooks({ limit: 200 }),
    ]);

    // Reviews performed by this supervisor (personalized)
    const myReviewed = allLogbooks
      .filter((entry) => entry.reviewedBy === user.id && entry.status !== 'Pending')
      .sort((a, b) => String(b.reviewedAt || b.date || '').localeCompare(String(a.reviewedAt || a.date || '')));
    const myApproved = myReviewed.filter((e) => e.status === 'Approved').length;
    const myRejected = myReviewed.filter((e) => e.status === 'Rejected').length;
    const myReviewedCount = myReviewed.length;
    const myApprovalRate = myReviewedCount ? Math.round((myApproved / myReviewedCount) * 100) : 0;

    // Pending queue: oldest first so nothing gets stuck.
    const pendingOldestFirst = [...pendingEntries].sort((a, b) => {
      const da = String(a.date || a.created_at || '');
      const db = String(b.date || b.created_at || '');
      return da.localeCompare(db);
    });

    if (focusText) {
      if (pendingEntries.length === 0) {
        focusText.textContent = myReviewedCount > 0
          ? `No pending submissions right now. You've reviewed ${myReviewedCount} ${myReviewedCount === 1 ? 'entry' : 'entries'} so far.`
          : 'No pending submissions right now. You are all caught up.';
      } else {
        const oldest = pendingOldestFirst[0];
        const wait = daysBetween(oldest?.date || oldest?.created_at);
        focusText.textContent = `${pendingEntries.length} ${pendingEntries.length === 1 ? 'submission needs' : 'submissions need'} your review. Oldest has been waiting ${formatWaiting(wait).toLowerCase()}.`;
      }
    }

    // Supervisor-specific stats: personal review workload/performance (not system totals like admin)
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
        const waitLabel = formatWaiting(waitDays);
        const waitClass = waitDays !== null && waitDays >= 3 ? 'text-rose-600 font-medium' : 'text-slate-600';
        return `
        <tr class="hover:bg-amber-50/40 transition-colors">
          <td class="px-6 py-4 font-medium text-slate-900">${escapeHtml(entry.studentName)}</td>
          <td class="px-6 py-4 text-slate-600">${escapeHtml(formatDate(entry.date))}</td>
          <td class="px-6 py-4 text-slate-600">${escapeHtml((entry.activities || '').slice(0, 55))}${(entry.activities || '').length > 55 ? '…' : ''}</td>
          <td class="px-6 py-4 ${waitClass}">${escapeHtml(waitLabel)}</td>
          <td class="px-6 py-4 text-right"><a href="review.html?id=${encodeURIComponent(entry.id)}" class="inline-flex items-center gap-1.5 bg-amber-500 hover:bg-amber-600 text-white text-xs px-3 py-1.5 rounded-md font-semibold">Review <i class="fa-solid fa-arrow-right" aria-hidden="true"></i></a></td>
        </tr>`;
      }).join('') : '<tr><td class="px-6 py-8 text-slate-500 text-center" colspan="5"><span class="inline-flex items-center gap-2"><i class="fa-solid fa-circle-check text-emerald-500"></i> No pending logbooks. You are all caught up.</span></td></tr>';
    }

    if (studentLoadTarget) {
      const counts = pendingEntries.reduce((acc, entry) => {
        const key = entry.studentName || 'Unknown student';
        acc[key] = (acc[key] || 0) + 1;
        return acc;
      }, {});
      const ranked = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 6);
      const max = ranked[0]?.[1] || 1;
      studentLoadTarget.innerHTML = ranked.length ? ranked.map(([name, count]) => `
        <div>
          <div class="flex items-center justify-between text-sm mb-1">
            <span class="font-medium text-slate-700 truncate pr-3">${escapeHtml(name)}</span>
            <span class="text-slate-500 shrink-0">${count} pending</span>
          </div>
          <div class="h-2 bg-slate-100 rounded-full overflow-hidden">
            <div class="h-full bg-amber-400 rounded-full" style="width:${Math.round((count / max) * 100)}%"></div>
          </div>
        </div>`).join('') : '<div class="text-sm text-slate-500 py-4 text-center">No students are waiting for review.</div>';
    }

    // Recently reviewed by this supervisor (unique to supervisor dashboard)
    if (reviewedBody) {
      const recentReviewed = myReviewed.slice(0, 6);
      reviewedBody.innerHTML = recentReviewed.length ? recentReviewed.map((entry) => `
        <tr class="hover:bg-slate-50 transition-colors">
          <td class="px-6 py-4 font-medium text-slate-900">${escapeHtml(entry.studentName)}</td>
          <td class="px-6 py-4 text-slate-600">${escapeHtml(formatDate(entry.date))}</td>
          <td class="px-6 py-4">${statusPillAmber(entry.status)}</td>
          <td class="px-6 py-4 text-slate-600">${escapeHtml((entry.reviewer_comment || '—').slice(0, 60))}${(entry.reviewer_comment || '').length > 60 ? '…' : ''}</td>
          <td class="px-6 py-4 text-right"><a href="review.html?id=${encodeURIComponent(entry.id)}" class="text-amber-700 hover:text-amber-900 font-medium text-sm">View</a></td>
        </tr>`).join('') : '<tr><td class="px-6 py-8 text-slate-500 text-center" colspan="5">You have not reviewed any logbooks yet. Start with the pending queue above.</td></tr>';
    }

    const pendingBadge = document.getElementById('pending-count-badge');
    if (pendingBadge) pendingBadge.textContent = String(pendingEntries.length);

    // Keep a reference to total for potential future use (avoid unused warning)
    void stats;
  } catch (error) {
    console.error('Unable to load supervisor dashboard:', error);
    showError(statsTarget, 'Unable to load supervisor dashboard data. Please refresh.');
    if (tableBody) tableBody.innerHTML = '<tr><td class="px-6 py-6 text-red-600" colspan="5">Unable to load pending logbooks.</td></tr>';
    if (reviewedBody) reviewedBody.innerHTML = '<tr><td class="px-6 py-6 text-red-600" colspan="5">Unable to load reviewed logbooks.</td></tr>';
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
    window.location.replace('index.html');
    return;
  }

  bindLogout();
  renderUserIdentity(currentUser);

  try {
    if (page === 'student_dashboard.html') await renderStudentDashboard(currentUser);
    if (page === 'supervisor_dashboard.html') await renderSupervisorDashboard(currentUser);
    // admin dashboard is handled by admin.js
  } catch (error) {
    console.error('Dashboard rendering error:', error);
  }
}

main();
