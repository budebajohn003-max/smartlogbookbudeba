import { loginUser, registerUser, getCurrentUser, logoutUser, getLandingPage } from './logbook_service.js';

const page = window.location.pathname.split('/').pop() || 'index.html';

function setStatus(message, type = 'info') {
  const el = document.getElementById('auth-status');
  if (!el) {
    if (message && type === 'error') alert(message);
    return;
  }
  el.textContent = message || '';
  el.dataset.type = type;
  el.hidden = !message;
}

function setBusy(form, busy, busyLabel) {
  if (!form) return;
  const button = form.querySelector('button[type="submit"]');
  if (!button) return;
  if (!button.dataset.defaultLabel) button.dataset.defaultLabel = button.textContent.trim();
  button.disabled = busy;
  button.textContent = busy ? busyLabel : button.dataset.defaultLabel;
  form.setAttribute('aria-busy', String(busy));
}

const currentUser = await getCurrentUser();
if ((page === 'index.html' || page === '' || page === 'register.html') && currentUser) {
  window.location.replace(getLandingPage(currentUser));
}

const loginForm = document.getElementById('loginForm');
if (loginForm) {
  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    setStatus('');
    setBusy(loginForm, true, 'Signing in...');
    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;
    try {
      const { data, error } = await loginUser({ email, password });
      if (error) {
        setStatus(error, 'error');
        return;
      }
      window.location.href = getLandingPage(data);
    } catch (error) {
      console.error('Login failed:', error);
      setStatus('Unable to sign in. Please check your connection and try again.', 'error');
    } finally {
      setBusy(loginForm, false, 'Signing in...');
    }
  });
}

const registerForm = document.getElementById('registerForm');
if (registerForm) {
  registerForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    setStatus('');
    const fullname = registerForm.querySelector('input[name="fullname"]').value.trim();
    const regno = registerForm.querySelector('input[name="regno"]').value.trim();
    const email = registerForm.querySelector('input[name="email"]').value.trim();
    const password = document.getElementById('password').value;
    const confirm = document.getElementById('confirm').value;
    if (password.length < 6) {
      setStatus('Password must be at least 6 characters.', 'error');
      return;
    }
    if (password !== confirm) {
      setStatus('Passwords do not match.', 'error');
      return;
    }
    setBusy(registerForm, true, 'Creating account...');
    try {
      const { error } = await registerUser({ fullname, regno, email, password });
      if (error) {
        setStatus(error, 'error');
        return;
      }
      registerForm.reset();
      setStatus('Registration received. Confirm your email, then sign in. Your account stays pending until an administrator approves it.', 'success');
    } catch (error) {
      console.error('Registration failed:', error);
      setStatus('Unable to create account. Please try again.', 'error');
    } finally {
      setBusy(registerForm, false, 'Creating account...');
    }
  });
}

const logoutButton = document.getElementById('logoutBtn');
if (logoutButton) {
  logoutButton.addEventListener('click', async (event) => {
    event.preventDefault();
    await logoutUser();
    window.location.href = 'index.html';
  });
}
