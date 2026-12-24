import {
  getCurrentUser,
  getLandingPage,
  canStudentViewPortal,
  getCourses,
  getMyEnrolments,
  submitEnrolment,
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
} else if (!canStudentViewPortal(user)) {
  window.location.replace('student.html?view=pending');
} else {
  document.documentElement.classList.remove('page-resolving');
  init(user);
}

function setPageStatus(message, type = 'error') {
  const el = document.getElementById('page-status');
  if (!el) return;
  el.textContent = message || '';
  el.className = `page-status ${message ? `show ${type}` : ''}`.trim();
}

function pill(status) {
  const key = String(status || 'Pending').toLowerCase();
  const cls = key === 'approved' ? 'approved' : key === 'rejected' ? 'rejected' : 'pending';
  return `<span class="status-pill ${cls}">${escapeHtml(status || 'Pending')}</span>`;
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

  await load();
}

async function load() {
  const courseList = document.getElementById('course-list');
  const enrolmentPanel = document.getElementById('enrolment-panel');
  const banner = document.getElementById('approval-banner');

  try {
    const [courses, enrolments] = await Promise.all([
      getCourses({ activeOnly: true }),
      getMyEnrolments(user.id),
    ]);

    const approved = enrolments.find((item) => item.status === 'Approved');
    const pending = enrolments.find((item) => item.status === 'Pending');
    const rejected = enrolments.find((item) => item.status === 'Rejected');

    if (banner) {
      if (approved) {
        banner.innerHTML = `<div class="notice approved"><i class="fa-solid fa-circle-check" aria-hidden="true"></i> Your enrolment in <strong>${escapeHtml(approved.courseName)}</strong> is verified. You can now submit logbooks.</div>`;
      } else if (pending) {
        banner.innerHTML = `<div class="notice pending"><i class="fa-solid fa-hourglass-half" aria-hidden="true"></i> Your enrolment in <strong>${escapeHtml(pending.courseName)}</strong> is waiting for administrator verification.</div>`;
      } else if (rejected) {
        banner.innerHTML = `<div class="notice rejected"><i class="fa-solid fa-circle-xmark" aria-hidden="true"></i> Your last enrolment was not verified. Review the feedback below and apply again.</div>`;
      } else {
        banner.innerHTML = `<div class="notice pending"><i class="fa-solid fa-circle-info" aria-hidden="true"></i> You have not applied for a course yet. Choose one below to start enrolment.</div>`;
      }
    }

    if (enrolmentPanel) {
      enrolmentPanel.innerHTML = enrolments.length ? enrolments.map((item) => `
        <div class="enrolment-row">
          <div class="enrolment-top">
            <div><strong>${escapeHtml(item.courseName)}</strong> <span class="course-code">${escapeHtml(item.courseCode)}</span></div>
            ${pill(item.status)}
          </div>
          <div class="enrolment-meta">Applied ${escapeHtml(formatDate(item.createdAt))}${item.verifiedAt ? ` · Verified ${escapeHtml(formatDate(item.verifiedAt))}` : ''}${item.department ? ` · ${escapeHtml(item.department)}` : ''}</div>
          ${item.reviewerComment ? `<div class="enrolment-feedback"><i class="fa-solid fa-comment-dots" aria-hidden="true"></i> ${escapeHtml(item.reviewerComment)}</div>` : ''}
        </div>`).join('') : `<div class="empty-state">No enrolment applications yet.</div>`;
    }

    if (courseList) {
      if (!courses.length) {
        courseList.innerHTML = `<div class="panel"><div class="empty-state">No courses are available yet. Ask an administrator to add a course.</div></div>`;
      } else {
        courseList.innerHTML = courses.map((course) => {
          const existing = enrolments.find((item) => item.courseId === course.id);
          let label = 'Apply for this course';
          let disabled = false;
          if (approved) { label = 'Enrolled'; disabled = true; }
          else if (existing?.status === 'Pending') { label = 'Pending review'; disabled = true; }
          else if (existing?.status === 'Approved') { label = 'Enrolled'; disabled = true; }
          else if (existing?.status === 'Rejected') { label = 'Re-apply'; }
          return `
            <article class="course-card">
              <span class="course-code">${escapeHtml(course.code)}</span>
              <h3>${escapeHtml(course.name)}</h3>
              ${course.department ? `<div class="course-meta"><i class="fa-solid fa-building-columns" aria-hidden="true"></i> ${escapeHtml(course.department)}</div>` : ''}
              ${course.durationMonths ? `<div class="course-meta"><i class="fa-solid fa-clock" aria-hidden="true"></i> ${escapeHtml(course.durationMonths)} months</div>` : ''}
              <p class="course-desc">${escapeHtml(course.description || 'No description provided.')}</p>
              <button type="button" class="course-apply" data-course-id="${escapeHtml(course.id)}" ${disabled ? 'disabled' : ''}>${label}</button>
            </article>`;
        }).join('');
      }
    }
  } catch (error) {
    console.error('Unable to load enrolment data:', error);
    setPageStatus(`Unable to load courses or enrolments. ${error.message || ''}`);
    if (courseList) courseList.innerHTML = `<div class="panel"><div class="error-state">Unable to load courses.</div></div>`;
    if (enrolmentPanel) enrolmentPanel.innerHTML = `<div class="error-state">Unable to load enrolments.</div>`;
  }
}

document.getElementById('course-list')?.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-course-id]');
  if (!button || button.disabled) return;
  const original = button.textContent;
  button.disabled = true;
  button.textContent = 'Submitting…';
  setPageStatus('');
  const { error } = await submitEnrolment(button.dataset.courseId);
  if (error) {
    setPageStatus(error, 'error');
    button.disabled = false;
    button.textContent = original;
    return;
  }
  setPageStatus('Enrolment submitted. It is now waiting for administrator verification.', 'success');
  await load();
});
