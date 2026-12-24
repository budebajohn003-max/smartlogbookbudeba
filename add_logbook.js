import { createLogbookEntry, getCurrentUser, getLandingPage, hasStudentAccess, canStudentViewPortal, logoutUser, getInitials } from './logbook_service.js';

    const statusEl = document.getElementById('form-status');
    const locationInput = document.getElementById('location');
    const photoInput = document.getElementById('photo');
    const imagePreview = document.getElementById('imagePreview');
    const form = document.getElementById('logbookForm');
    const submitBtn = document.getElementById('submitBtn');
    const resetBtn = document.getElementById('resetBtn');
    const dateInput = document.getElementById('date');
    let accessAllowed = true;
    let activeReader = null;

    function showStatus(message, type = 'info') {
      statusEl.textContent = message;
      statusEl.className = `status-message show ${type}`;
    }
    function clearStatus() { statusEl.textContent = ''; statusEl.className = 'status-message'; }
    function setSubmitting(isSubmitting) {
      submitBtn.disabled = isSubmitting || !accessAllowed;
      resetBtn.disabled = isSubmitting;
      submitBtn.innerHTML = isSubmitting ? '<i class="fa-solid fa-spinner fa-spin"></i> Submitting...' : '<i class="fa-solid fa-paper-plane"></i> Submit logbook';
    }
    function setToday() {
      const now = new Date();
      const localDate = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
      dateInput.value = localDate.toISOString().slice(0, 10);
    }
    function clearPhotoPreview() {
      if (activeReader) {
        activeReader.onload = null;
        activeReader.onerror = null;
        activeReader.abort();
        activeReader = null;
      }
      photoInput.value = '';
      imagePreview.removeAttribute('src');
      imagePreview.style.display = 'none';
    }

    const currentUser = await getCurrentUser();
    if (!currentUser) {
      window.location.replace('index.html');
      throw new Error('Unauthenticated');
    }
    if (currentUser.role !== 'student') {
      window.location.replace(getLandingPage(currentUser));
      throw new Error('Wrong role');
    }
    if (!canStudentViewPortal(currentUser)) {
      window.location.replace('student.html?view=pending');
      throw new Error('Student account suspended');
    }

    // Pending students can fill and clear the form, but submission stays locked
    // until verification/activation is approved (also enforced server-side).
    accessAllowed = hasStudentAccess(currentUser);
    if (!accessAllowed) {
      const reason = currentUser.verificationReason || currentUser.statusNote || '';
      showStatus(`You can prepare your entry, but you cannot submit official logbooks until an administrator verifies/activates your account.${reason ? ' Comment: ' + reason : ''}`, 'error');
      submitBtn.disabled = true;
      submitBtn.title = 'Submission locked until verification/activation is approved.';
    }

    document.querySelectorAll('[data-user-name]').forEach((el) => el.textContent = currentUser.fullname || currentUser.email);
    document.querySelectorAll('[data-user-role]').forEach((el) => el.textContent = currentUser.role);
    document.querySelectorAll('[data-user-avatar]').forEach((el) => el.textContent = getInitials(currentUser.fullname || currentUser.email));
    document.getElementById('logoutBtn').addEventListener('click', async (e) => { e.preventDefault(); await logoutUser(); window.location.href = 'index.html'; });

    setToday();

    // Geolocation (non-blocking)
    if ('geolocation' in navigator) {
      locationInput.value = 'Detecting location...';
      navigator.geolocation.getCurrentPosition(async (position) => {
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        locationInput.value = `Lat: ${lat.toFixed(5)}, Lng: ${lng.toFixed(5)}`;
        try {
          const resp = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}`);
          if (resp.ok) {
            const data = await resp.json();
            if (data?.display_name) locationInput.value = data.display_name;
          }
        } catch (_) { /* keep coordinates */ }
      }, () => { locationInput.value = 'Location unavailable (permission denied)'; }, { timeout: 10000 });
    } else {
      locationInput.value = 'Geolocation not supported';
    }

    photoInput.addEventListener('change', () => {
      const file = photoInput.files?.[0] || null;
      clearPhotoPreview();
      if (!file) return;
      if (!file.type.startsWith('image/')) { showStatus('Please select a valid image file.', 'error'); photoInput.value = ''; return; }
      if (file.size > 5 * 1024 * 1024) { showStatus('Image must be 5MB or smaller.', 'error'); photoInput.value = ''; return; }
      clearStatus();
      const reader = new FileReader();
      activeReader = reader;
      reader.onload = (ev) => {
        if (activeReader !== reader) return;
        activeReader = null;
        imagePreview.src = String(ev.target?.result || '');
        imagePreview.style.display = 'block';
      };
      reader.onerror = () => {
        if (activeReader === reader) activeReader = null;
        photoInput.value = '';
        clearPhotoPreview();
        showStatus('Unable to read the selected image. Please choose another file.', 'error');
      };
      reader.readAsDataURL(file);
    });

    form.addEventListener('reset', () => {
      clearStatus();
      clearPhotoPreview();
      setTimeout(setToday, 0);
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!accessAllowed) {
        showStatus('Your account is not verified and approved yet. You cannot submit logbooks.', 'error');
        return;
      }
      clearStatus();
      const date = dateInput.value;
      const location = locationInput.value.trim();
      const activities = document.getElementById('activities').value.trim();
      const problem = document.getElementById('problem').value.trim();
      const solution = document.getElementById('solution').value.trim();
      const photoFile = photoInput.files?.[0] || null;

      if (!date) { showStatus('Please select a date.', 'error'); return; }
      if (!activities) { showStatus('Please describe the activities performed.', 'error'); return; }
      if (photoFile && photoFile.size > 5 * 1024 * 1024) { showStatus('Image must be 5MB or smaller.', 'error'); return; }

      setSubmitting(true);
      showStatus('Submitting your logbook...', 'info');
      try {
        const result = await createLogbookEntry({ date, location, activities, problem, solution }, photoFile);
        if (!result || result.error || !result.data) {
          throw new Error(result?.error || 'Failed to submit logbook. Please try again.');
        }
        form.reset();
        showStatus('Logbook submitted successfully. Redirecting...', 'success');
        setTimeout(() => { window.location.href = 'student.html?view=logbooks'; }, 900);
      } catch (error) {
        console.error('Logbook submission failed:', error);
        showStatus(error?.message || 'Failed to submit logbook. Please try again.', 'error');
        setSubmitting(false);
      }
    });
