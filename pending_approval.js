import {
  getCurrentUser,
  logoutUser,
  getLandingPage,
  getMyEnrolments,
  hasStudentAccess,
  escapeHtml,
} from './logbook_service.js';

const statusEl = document.getElementById('auth-status');
const iconEl = document.getElementById('approval-icon');
const messageEl = document.getElementById('approval-message');
const titleEl = document.getElementById('approval-title');

function setStatus(message, type = 'info') {
  if (!statusEl) return;
  statusEl.textContent = message || '';
  statusEl.dataset.type = type;
  statusEl.hidden = !message;
}

function render(user) {
  const account = String(user.accountStatus || user.status || 'Pending').trim().toLowerCase();
  const verification = String(user.verificationStatus || 'Pending').trim().toLowerCase();
  const reason = String(user.verificationReason || user.suspendedReason || user.verificationNote || user.statusNote || '').trim();

  if (hasStudentAccess(user)) {
    setStatus('Your account is verified and approved. Checking your academic enrolment…', 'success');
    window.location.replace('my_academic.html');
    return;
  }

  let title = 'Pending verification';
  let icon = 'fa-hourglass-half';
  let tone = 'pending';
  let message = 'Your academic information is awaiting administrator verification. An administrator will check your registration details against official student records.';

  if (account === 'suspended') {
    title = 'Account suspended';
    icon = 'fa-ban';
    tone = 'rejected';
    message = 'Your account is currently suspended. Please contact the system administrator.';
  } else if (verification === 'rejected') {
    title = 'Verification rejected';
    icon = 'fa-circle-xmark';
    tone = 'rejected';
    message = 'Your verification request was rejected. Please review the administrator\'s comments.';
  } else if (account === 'rejected') {
    title = 'Verification unsuccessful';
    icon = 'fa-circle-xmark';
    tone = 'rejected';
    message = 'Your registration details could not be verified automatically. Please confirm your registration number and full name match the official student records.';
  } else if (verification === 'approved' && (account === 'pending' || account === 'rejected')) {
    title = 'Verified, activation pending';
    icon = 'fa-user-check';
    tone = 'pending';
    message = 'Your academic information was verified. If access is not active yet, please contact the administrator.';
  }

  if (reason && (tone === 'rejected' || account === 'suspended')) {
    message += `<br><strong>Reason / comment:</strong> ${escapeHtml(reason)}`;
  }
  if (tone === 'rejected' && account !== 'suspended') {
    message += '<br>Please contact the administrator to correct your details and request re-verification.';
  }

  if (titleEl) titleEl.textContent = title;
  if (iconEl) {
    iconEl.className = `approval-icon ${tone}`;
    iconEl.innerHTML = `<i class="fa-solid ${icon}" aria-hidden="true"></i>`;
  }
  if (messageEl) messageEl.innerHTML = message;
  setStatus('', 'info');
}

async function check() {
  const user = await getCurrentUser();
  if (!user) {
    window.location.replace('index.html');
    return;
  }
  if (user.role !== 'student') {
    window.location.replace(getLandingPage(user));
    return;
  }
  if (!hasStudentAccess(user)) {
    render(user);
    return;
  }
  try {
    const enrolments = await getMyEnrolments(user.id);
    if (!enrolments.some((item) => item.status === 'Approved')) {
      window.location.replace('my_academic.html');
      return;
    }
    render(user);
  } catch (error) {
    console.error('Unable to check enrolment:', error);
    render(user);
  }
}

document.getElementById('checkAgainBtn')?.addEventListener('click', async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  button.textContent = 'Checking…';
  await check();
  button.disabled = false;
  button.textContent = 'Check again';
});

document.getElementById('logoutBtn')?.addEventListener('click', async (event) => {
  event.preventDefault();
  await logoutUser();
  window.location.href = 'index.html';
});

check();
