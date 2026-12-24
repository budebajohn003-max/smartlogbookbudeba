import { loginUser, registerUser, resendSignupConfirmation, getCurrentUser, logoutUser, resolveLandingPage } from './logbook_service.js';

const page = window.location.pathname.split('/').pop() || 'index.html';

function applyAuthMode() {
  const mode = window.location.hash === '#register' ? 'register' : 'login';
  document.body.dataset.authMode = mode;
  document.title = mode === 'register' ? 'Create account | Smart Logbook System' : 'Sign in | Smart Logbook System';
  setStatus('');
}
applyAuthMode();
window.addEventListener('hashchange', applyAuthMode);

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

function setStatusHtml(html, type = 'info') {
  const el = document.getElementById('auth-status');
  if (!el) return;
  el.innerHTML = html || '';
  el.dataset.type = type;
  el.hidden = !html;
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

// Let users reveal/hide what they typed in password fields.
document.querySelectorAll('[data-password-toggle]').forEach((button) => {
  button.addEventListener('click', () => {
    const input = document.getElementById(button.dataset.passwordToggle);
    if (!input) return;
    const reveal = input.type === 'password';
    input.type = reveal ? 'text' : 'password';
    button.setAttribute('aria-pressed', String(reveal));
    button.setAttribute('aria-label', reveal ? 'Hide password' : 'Show password');
    const icon = button.querySelector('i');
    if (icon) icon.className = reveal ? 'fa-solid fa-eye-slash' : 'fa-solid fa-eye';
    input.focus();
  });
});

// Live confirmation feedback while registering.
const passwordInput = document.getElementById('register-password');
const confirmInput = document.getElementById('confirm');
const passwordMatch = document.getElementById('password-match');

function updatePasswordMatch() {
  if (!passwordMatch || !passwordInput || !confirmInput) return;
  const password = passwordInput.value;
  const confirmation = confirmInput.value;
  passwordMatch.className = 'password-hint';
  if (!password && !confirmation) {
    passwordMatch.textContent = '';
  } else if (!confirmation) {
    passwordMatch.textContent = 'Re-enter your password to confirm it.';
  } else if (password === confirmation) {
    passwordMatch.textContent = '✓ Passwords match.';
    passwordMatch.classList.add('match');
  } else {
    passwordMatch.textContent = 'Passwords do not match.';
    passwordMatch.classList.add('mismatch');
  }
}

passwordInput?.addEventListener('input', updatePasswordMatch);
confirmInput?.addEventListener('input', updatePasswordMatch);
updatePasswordMatch();

const currentUser = await getCurrentUser();
if ((page === 'index.html' || page === '') && currentUser) {
  window.location.replace(await resolveLandingPage(currentUser));
} else {
  applyAuthMode();
  document.documentElement.classList.remove('auth-checking');
}

const loginForm = document.getElementById('loginForm');
if (loginForm) {
  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    setStatus('');
    let redirecting = false;
    setBusy(loginForm, true, 'Signing in...');
    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;
    try {
      const { data, error } = await loginUser({ email, password });
      if (error) {
        const lower = String(error).toLowerCase();
        if (lower.includes('not confirmed')) {
          setStatusHtml(`${escapeForHtml(error)} <button type="button" id="resend-confirm-login" class="btn-link" style="margin-left:6px;text-decoration:underline;background:none;border:0;padding:0;color:inherit;cursor:pointer;font:inherit;">Resend confirmation email</button>`, 'error');
          document.getElementById('resend-confirm-login')?.addEventListener('click', async (e) => {
            const btn = e.currentTarget;
            btn.disabled = true;
            btn.textContent = 'Sending...';
            const r = await resendSignupConfirmation(email);
            setStatus(r.error || 'Confirmation email sent. Check your inbox and spam folder, then sign in.', r.error ? 'error' : 'success');
          });
        } else {
          setStatus(error, 'error');
        }
        return;
      }
      const target = await resolveLandingPage(data);
      redirecting = true;
      window.location.replace(target);
    } catch (error) {
      console.error('Login failed:', error);
      setStatus('Unable to sign in. Please check your connection and try again.', 'error');
    } finally {
      if (!redirecting) setBusy(loginForm, false, 'Signing in...');
    }
  });
}

function escapeForHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const registerForm = document.getElementById('registerForm');
if (registerForm) {
  registerForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    setStatus('');
    const fullname = registerForm.querySelector('input[name="fullname"]').value.trim();
    const regno = registerForm.querySelector('input[name="regno"]').value.trim();
    const email = registerForm.querySelector('input[name="email"]').value.trim();
    const password = registerForm.querySelector('input[name="password"]').value;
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
      const { data, error } = await registerUser({ fullname, regno, email, password });
      if (error) {
        setStatus(error, 'error');
        return;
      }
      registerForm.reset();
      if (data?.confirmationRequired) {
        setStatusHtml(`Account created. <strong>Confirm your email</strong> using the link sent to <strong>${escapeForHtml(data.email || email)}</strong>, then sign in. If your details exactly match the official student records, verification may be automatic after sign-in; otherwise an administrator will review your case. <button type="button" id="resend-confirm-register" class="btn-link" style="margin-left:6px;text-decoration:underline;background:none;border:0;padding:0;color:inherit;cursor:pointer;font:inherit;">Resend confirmation email</button>`, 'success');
        document.getElementById('resend-confirm-register')?.addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          btn.disabled = true;
          btn.textContent = 'Sending...';
          const r = await resendSignupConfirmation(data.email || email);
          setStatus(r.error || `Confirmation email sent to ${data.email || email}. Check your inbox and spam folder.`, r.error ? 'error' : 'success');
        });
      } else {
        setStatus('Account created and signed in session established. You can continue to sign in.', 'success');
      }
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
