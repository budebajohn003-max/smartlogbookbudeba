import {
  getCurrentUser,
  logoutUser,
  getLandingPage,
  getMyEnrolments,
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
  const status = String(user.status || 'Pending').trim().toLowerCase();
  const note = String(user.statusNote || '').trim();

  if (status === 'approved') {
    setStatus('Your registration is approved. Checking your enrolment…', 'success');
    window.location.replace('my_enrolment.html');
    return;
  }

  const rejected = status === 'rejected';
  if (titleEl) titleEl.textContent = rejected ? 'Registration not approved' : 'Awaiting admin approval';
  if (iconEl) {
    iconEl.className = `approval-icon ${rejected ? 'rejected' : 'pending'}`;
    iconEl.innerHTML = `<i class="fa-solid ${rejected ? 'fa-circle-xmark' : 'fa-hourglass-half'}" aria-hidden="true"></i>`;
  }
  if (messageEl) {
    messageEl.innerHTML = rejected
      ? `Your registration was not approved.${note ? `<br><strong>Reason:</strong> ${escapeHtml(note)}` : ''}<br>Ask the administrator to review your details, then check again.`
      : 'Your account was created and is waiting for administrator approval. Once approved, you can choose a course and complete enrolment before submitting logbooks.';
  }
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
  try {
    const enrolments = await getMyEnrolments(user.id);
    if (user.status === 'Approved' && !enrolments.some((item) => item.status === 'Approved')) {
      window.location.replace('my_enrolment.html');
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
