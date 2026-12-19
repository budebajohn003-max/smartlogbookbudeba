import {
  getCurrentUser,
  getLandingPage,
  getOfficialStudentRecord,
  getMyStudentEnrolments,
  getEnrolmentCourses,
  logoutUser,
  escapeHtml,
  formatDate,
  getInitials,
} from './logbook_service.js';

const user = await getCurrentUser();
if (!user) {
  window.location.replace('index.html');
} else if (user.role !== 'student') {
  window.location.replace(getLandingPage(user));
} else if (String(user.status || 'Approved').toLowerCase() !== 'approved') {
  window.location.replace('pending_approval.html');
} else {
  init(user);
}

function setPageStatus(message, type = 'error') {
  const el = document.getElementById('page-status');
  if (!el) return;
  el.textContent = message || '';
  el.className = `page-status ${message ? `show ${type}` : ''}`.trim();
}

function badge(status, label) {
  const key = String(status || 'Pending').toLowerCase();
  const cls = key === 'approved' ? 'approved' : key === 'rejected' ? 'rejected' : 'pending';
  return `<span class="status-pill ${cls}">${escapeHtml(label || status || 'Pending')}</span>`;
}

async function init(currentUser) {
  document.querySelectorAll('[data-user-name], .user-name').forEach((el) => {
    el.textContent = currentUser.fullname || currentUser.email || 'Student';
  });
  document.querySelectorAll('[data-user-role]').forEach((el) => { el.textContent = currentUser.role; });
  document.querySelectorAll('[data-user-avatar], .avatar').forEach((el) => {
    el.textContent = getInitials(currentUser.fullname || currentUser.email);
  });

  document.getElementById('logoutBtn')?.addEventListener('click', async (event) => {
    event.preventDefault();
    await logoutUser();
    window.location.href = 'index.html';
  });

  let enrolments;
  let record;
  try {
    [enrolments, record] = await Promise.all([
      getMyStudentEnrolments(currentUser.id),
      getOfficialStudentRecord(currentUser.regno),
    ]);
  } catch (error) {
    // The academic module has not been deployed in Supabase yet.
    console.info('Academic module unavailable; using the existing course-request page.', error);
    window.location.replace('my_enrolment.html');
    return;
  }

  const current = enrolments.find((item) => item.isCurrent && item.status === 'Approved');
  const latest = current || enrolments[0] || null;
  let courses = [];
  if (current) {
    courses = await getEnrolmentCourses(current.id).catch(() => []);
  }

  renderSummary(currentUser, record, current, courses.length);
  renderProfile(currentUser, record, current);
  renderEnrolment(latest);
  renderCourses(courses, current);
}

function renderSummary(currentUser, record, current, courseCount) {
  const target = document.getElementById('approval-banner');
  if (target) {
    if (current) {
      target.innerHTML = `<div class="notice approved"><i class="fa-solid fa-circle-check" aria-hidden="true"></i> Your academic enrolment is verified. You can submit logbooks.</div>`;
    } else {
      target.innerHTML = `<div class="notice pending"><i class="fa-solid fa-hourglass-half" aria-hidden="true"></i> Your academic information is being prepared. An administrator must verify your account, create your enrolment and assign your courses.</div>`;
    }
  }

  const summary = document.getElementById('summary-cards');
  if (!summary) return;
  summary.innerHTML = `
    <div class="summary-card"><p>Account</p><h3>${escapeHtml(String(currentUser.status || 'Pending'))}</h3><small>Registration verification</small></div>
    <div class="summary-card"><p>Programme</p><h3>${escapeHtml(current?.programmeName || record?.programmeName || 'Not assigned')}</h3><small>${escapeHtml(current?.programmeCode || record?.programmeCode || '—')}</small></div>
    <div class="summary-card"><p>Academic year</p><h3>${escapeHtml(current?.academicYear || 'Not assigned')}</h3><small>Current enrolment</small></div>
    <div class="summary-card"><p>Assigned courses</p><h3>${courseCount}</h3><small>Officially assigned to you</small></div>`;
}

function renderProfile(currentUser, record, current) {
  const target = document.getElementById('profile-details');
  if (!target) return;
  const items = [
    ['Full name', record?.fullname || currentUser.fullname],
    ['Registration number', record?.regno || currentUser.regno],
    ['Programme', record?.programmeName || 'Not assigned'],
    ['Academic level', current?.levelName || 'Not assigned'],
    ['Email', record?.email || currentUser.email],
    ['Verification', String(currentUser.status || 'Pending')],
  ];
  target.innerHTML = items.map(([label, value]) => `<div class="profile-item"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value || '—')}</strong></div>`).join('');
}

function renderEnrolment(enrolment) {
  const target = document.getElementById('enrolment-details');
  if (!target) return;
  if (!enrolment) {
    target.innerHTML = `<div class="empty-state">No enrolment has been created for you yet. Ask an administrator to create one.</div>`;
    return;
  }
  target.innerHTML = `
    <div class="enrolment-row">
      <div class="enrolment-top"><strong>${escapeHtml(enrolment.programmeName)}</strong>${badge(enrolment.status, enrolment.isCurrent ? `${enrolment.status} · Current` : enrolment.status)}</div>
      <div class="enrolment-meta">Academic year: ${escapeHtml(enrolment.academicYear || '—')} · Level: ${escapeHtml(enrolment.levelName || enrolment.levelCode || '—')} · Created ${escapeHtml(formatDate(enrolment.createdAt))}</div>
      ${enrolment.reviewerComment ? `<div class="enrolment-feedback"><i class="fa-solid fa-comment-dots" aria-hidden="true"></i> ${escapeHtml(enrolment.reviewerComment)}</div>` : ''}
    </div>`;
}

function renderCourses(courses, current) {
  const target = document.getElementById('assigned-courses');
  if (!target) return;
  if (!current) {
    target.innerHTML = `<div class="empty-state">Courses appear here after your enrolment is approved and courses are assigned.</div>`;
    return;
  }
  target.innerHTML = courses.length ? courses.map((course) => `
    <div class="course-row">
      <div><strong>${escapeHtml(course.code)} — ${escapeHtml(course.name)}</strong><small>${escapeHtml(course.department || 'Assigned to your enrolment')}</small></div>
      <span class="status-pill approved">Assigned</span>
    </div>`).join('') : `<div class="empty-state">No courses have been assigned to your approved enrolment yet.</div>`;
}
