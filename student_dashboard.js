import {
  getCurrentUser,
  logoutUser,
  getMyLogbooks,
  getMyEnrolments,
  getMyStudentEnrolments,
  getLandingPage,
  hasStudentAccess,
  canStudentViewPortal,
  escapeHtml,
  formatDate,
  getInitials,
} from './logbook_service.js';

const currentUser = await getCurrentUser();
if (!currentUser) {
  window.location.replace('index.html');
} else if (currentUser.role !== 'student') {
  window.location.replace(getLandingPage(currentUser));
} else if (!canStudentViewPortal(currentUser)) {
  window.location.replace('pending_approval.html');
} else {
  bindLogout();
  renderUserIdentity(currentUser);
  renderAccessNotice(currentUser);
  checkEnrolmentAndRender(currentUser);
}

async function checkEnrolmentAndRender(user) {
  // Pending/rejected (non-suspended) students may view their dashboard.
  // Do not force enrolment redirects on them; show status/notice instead.
  if (!hasStudentAccess(user)) {
    renderStudentDashboard(user);
    return;
  }

  // Prefer the new academic enrolment when the module is deployed.
  let academicChecked = false;
  try {
    const academic = await getMyStudentEnrolments(user.id);
    academicChecked = true;
    if (academic.length) {
      if (!academic.some((item) => item.isCurrent && item.status === 'Approved')) {
        window.location.replace('my_academic.html');
        return;
      }
      renderStudentDashboard(user);
      return;
    }
    // Module is live, but the admin has not created an enrolment yet.
    window.location.replace('my_academic.html');
    return;
  } catch (error) {
    console.info('Academic enrolment module not available yet; checking course requests.', error);
  }
  // Backwards compatibility with the course-request enrolment flow.
  if (!academicChecked) try {
    const enrolments = await getMyEnrolments(user.id);
    if (!enrolments.some((item) => item.status === 'Approved')) {
      window.location.replace('my_enrolment.html');
      return;
    }
  } catch (error) {
    console.error('Unable to check enrolment:', error);
  }
  renderStudentDashboard(user);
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

function renderAccessNotice(user) {
  const target = document.getElementById('student-access-notice');
  if (!target) return;
  if (hasStudentAccess(user)) { target.hidden = true; target.innerHTML = ''; return; }
  const v = String(user.verificationStatus || 'Pending').toLowerCase();
  const reason = user.verificationReason || user.statusNote || '';
  let title = 'Verification pending';
  let tone = 'pending';
  let msg = 'Your account can view this dashboard, but protected actions (such as submitting official logbooks) are locked until an administrator verifies your registration and your account is active.';
  if (v === 'rejected') { title = 'Verification rejected'; tone = 'rejected'; msg = 'Your account can view this dashboard, but protected academic actions are locked because verification was rejected. Contact the administrator to correct your details.'; }
  target.hidden = false;
  target.className = `notice ${tone}`;
  target.innerHTML = `<strong>${escapeHtml(title)}.</strong> ${escapeHtml(msg)}${reason ? ` <span style="display:block;margin-top:6px;"><strong>Comment:</strong> ${escapeHtml(reason)}</span>` : ''}`;
}

function statusPill(status) {
  const normalized = String(status || 'Pending').toLowerCase();
  const cls = normalized === 'approved' ? 'approved' : normalized === 'rejected' ? 'rejected' : 'pending';
  return `<span class="status-pill ${cls}">${escapeHtml(status || 'Pending')}</span>`;
}

function setText(id, value) { const el = document.getElementById(id); if (el) el.textContent = value; }
function showError(target, message) { if (!target) return; target.innerHTML = `<div class="error-state" role="alert">${escapeHtml(message)}</div>`; }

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
      if (total === 0) focusText.textContent = "You haven't submitted any logbooks yet. Start by recording today's practical training activity.";
      else if (rejected > 0) focusText.textContent = `You have ${rejected} rejected ${rejected === 1 ? 'entry' : 'entries'} with feedback to review. Fix the issues and keep your record up to date.`;
      else if (pending > 0) focusText.textContent = `You have ${pending} ${pending === 1 ? 'entry' : 'entries'} waiting for supervisor review. Your latest submission was ${formatDate(latest?.date)}.`;
      else focusText.textContent = 'Great work — all your submitted logbooks have been approved.';
    }

    if (statsTarget) {
      statsTarget.innerHTML = `
        <article class="card"><div class="card-icon-wrap blue"><i class="fa-solid fa-book-bookmark" aria-hidden="true"></i></div><div><h3>${total}</h3><p>My total entries</p></div></article>
        <article class="card"><div class="card-icon-wrap amber"><i class="fa-solid fa-hourglass-half" aria-hidden="true"></i></div><div><h3>${pending}</h3><p>Awaiting review</p></div></article>
        <article class="card"><div class="card-icon-wrap green"><i class="fa-solid fa-circle-check" aria-hidden="true"></i></div><div><h3>${approved}</h3><p>Approved entries</p></div></article>
        <article class="card"><div class="card-icon-wrap rose"><i class="fa-solid fa-circle-xmark" aria-hidden="true"></i></div><div><h3>${rejected}</h3><p>Needs revision</p></div></article>`;
    }

    if (actionTarget) {
      const items = rejectedWithFeedback.length ? rejectedWithFeedback.map((entry) => `
        <li class="attention-item">
          <div class="attention-meta"><span class="attention-date">${escapeHtml(formatDate(entry.date))}</span>${statusPill(entry.status)}</div>
          <p class="attention-text">${escapeHtml((entry.activities || 'Logbook entry').slice(0, 90))}${(entry.activities || '').length > 90 ? '…' : ''}</p>
          <p class="attention-feedback"><i class="fa-solid fa-comment-dots" aria-hidden="true"></i> ${escapeHtml(entry.reviewer_comment || 'Reviewer left no comment.')}</p>
        </li>`).join('') : `<div class="empty-state compact"><i class="fa-solid fa-circle-check" aria-hidden="true"></i><p>${pending > 0 ? 'No rejected entries. Your pending submissions are waiting for review.' : 'No action needed right now. Keep logging your daily activities.'}</p></div>`;
      actionTarget.innerHTML = `<div class="panel-header"><div><h3><i class="fa-solid fa-triangle-exclamation text-amber" aria-hidden="true"></i> Needs your attention</h3><p class="panel-sub">Rejected entries with supervisor feedback that you may need to act on.</p></div></div>${rejectedWithFeedback.length ? `<ul class="attention-list">${items}</ul>` : items}`;
    }

    if (progressTarget) {
      const pct = (count) => (total ? Math.round((count / total) * 100) : 0);
      progressTarget.innerHTML = `
        <div class="panel-header"><div><h3><i class="fa-solid fa-chart-simple text-blue" aria-hidden="true"></i> My progress</h3><p class="panel-sub">A quick view of your submission outcomes.</p></div><span class="metric-badge">${approvalRate}% approved</span></div>
        <div class="progress-stack">
          <div class="progress-row"><div class="progress-label"><span>Approved</span><span>${approved}/${total || 0}</span></div><div class="progress-track"><div class="progress-fill green" style="width:${pct(approved)}%"></div></div></div>
          <div class="progress-row"><div class="progress-label"><span>Pending</span><span>${pending}/${total || 0}</span></div><div class="progress-track"><div class="progress-fill amber" style="width:${pct(pending)}%"></div></div></div>
          <div class="progress-row"><div class="progress-label"><span>Rejected</span><span>${rejected}/${total || 0}</span></div><div class="progress-track"><div class="progress-fill rose" style="width:${pct(rejected)}%"></div></div></div>
        </div>
        <div class="progress-note"><p><strong>Last submission:</strong> ${latest ? escapeHtml(formatDate(latest.date)) : 'No submissions yet'}</p><p><strong>Latest status:</strong> ${latest ? statusPill(latest.status) : '<span class="muted">—</span>'}</p></div>`;
    }

    if (recentTarget) {
      const recent = myLogbooks.slice(0, 5);
      recentTarget.innerHTML = recent.length ? `
        <div class="panel"><div class="panel-header"><div><h3>My recent logbooks</h3><p class="panel-sub">Your latest submissions and their review status.</p></div><a class="panel-link" href="my_logbooks.html">View all</a></div>
          <div class="table-wrap"><table class="data-table"><thead><tr><th>Date</th><th>Activities</th><th>Status</th><th>Feedback</th></tr></thead><tbody>
            ${recent.map((entry) => `<tr><td>${escapeHtml(formatDate(entry.date))}</td><td>${escapeHtml((entry.activities || '—').slice(0, 70))}${(entry.activities || '').length > 70 ? '…' : ''}</td><td>${statusPill(entry.status)}</td><td class="muted">${escapeHtml(entry.reviewer_comment || 'No feedback yet')}</td></tr>`).join('')}
          </tbody></table></div></div>` : `<div class="panel"><div class="empty-state">No logbooks yet. <a class="btn-link" href="add_logbook_page.html">Create your first logbook</a>.</div></div>`;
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
