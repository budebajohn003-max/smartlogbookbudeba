import {
  getCurrentUser,
  logoutUser,
  getLandingPage,
  canStudentViewPortal,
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
    setStatus('Your account is verified and active. Redirecting to your dashboard…', 'success');
    window.location.replace('student.html?view=dashboard');
    return;
  }
  document.documentElement.classList.remove('page-resolving');

  let title = 'Pending verification';
  let icon = 'fa-hourglass-half';
  let tone = 'pending';
  let message = 'Your account is awaiting administrator verification. You can still sign in and view your dashboard, but protected actions (such as submitting official logbooks) are locked until verification is approved.';

  if (account === 'suspended') {
    title = 'Account suspended';
    icon = 'fa-ban';
    tone = 'rejected';
    message = 'Your account is currently suspended. You cannot access student workspace features. Please contact the system administrator.';
  } else if (verification === 'rejected') {
    title = 'Verification rejected';
    icon = 'fa-circle-xmark';
    tone = 'rejected';
    message = 'Your verification request was rejected. You can view your dashboard status, but protected actions are locked until an administrator resolves this.';
  } else if (verification === 'approved' && account !== 'active' && account !== 'approved') {
    title = 'Verified, activation pending';
    icon = 'fa-user-check';
    tone = 'pending';
    message = 'Your academic information was verified. If account activation is still pending, please contact the administrator.';
  }

  if (reason) {
    message += `<br><strong>Reason / comment:</strong> ${escapeHtml(reason)}`;
  }
  if (account !== 'suspended') {
    message += '<br><br><a href="student.html?view=dashboard" class="btn-link" style="font-weight:700;">Go to my dashboard</a>';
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
  // Role-based routing before student verification logic.
  if (user.role !== 'student') {
    window.location.replace(getLandingPage(user));
    return;
  }
  if (hasStudentAccess(user)) {
    window.location.replace('student.html?view=dashboard');
    return;
  }
  // Pending/rejected but non-suspended students can view dashboard; only suspended must stay here.
  if (canStudentViewPortal(user)) {
    render(user);
    return;
  }
  render(user);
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
