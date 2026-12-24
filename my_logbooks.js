import { getCurrentUser, getMyLogbooks, logoutUser, getLandingPage, canStudentViewPortal, escapeHtml, formatDate, getInitials } from './logbook_service.js';

    const user = await getCurrentUser();
    if (!user) {
      window.location.replace('index.html');
    } else if (user.role !== 'student') {
      window.location.replace(getLandingPage(user));
    } else if (!canStudentViewPortal(user)) {
      window.location.replace('student.html?view=pending');
    } else {
      document.querySelectorAll('[data-user-name]').forEach((el) => el.textContent = user.fullname || user.email);
      document.querySelectorAll('[data-user-role]').forEach((el) => el.textContent = user.role);
      document.querySelectorAll('[data-user-avatar]').forEach((el) => el.textContent = getInitials(user.fullname || user.email));

      document.getElementById('logoutBtn').addEventListener('click', async (event) => {
        event.preventDefault();
        await logoutUser();
        window.location.href = 'index.html';
      });

      const list = document.getElementById('logbook-list');
      const filter = document.getElementById('statusFilter');
      let entries = [];

      function statusClass(status) {
        const s = String(status || 'Pending').toLowerCase();
        return s === 'approved' ? 'approved' : s === 'rejected' ? 'rejected' : 'pending';
      }

      function render() {
        const selected = filter.value;
        const visible = selected === 'all' ? entries : entries.filter((e) => e.status === selected);
        if (!visible.length) {
          list.innerHTML = `<div class="empty-state-box">${entries.length ? 'No logbooks match this filter.' : 'You have not submitted a logbook yet. <a class="btn-link" href="student.html?view=add_logbook">Add your first logbook</a>.'}</div>`;
          return;
        }
        list.innerHTML = visible.map((entry) => `
          <article class="logbook-entry">
            <header>
              <div>
                <h3>${escapeHtml(formatDate(entry.date))}</h3>
                <p class="entry-sub">Submitted ${escapeHtml(formatDate(String(entry.created_at || '').slice(0,10)))}</p>
              </div>
              <span class="status-pill ${statusClass(entry.status)}">${escapeHtml(entry.status || 'Pending')}</span>
            </header>
            <p class="entry-meta"><i class="fa-solid fa-location-dot" aria-hidden="true"></i> ${escapeHtml(entry.location || 'No location recorded')}</p>
            <p class="entry-body">${escapeHtml(entry.activities || '')}</p>
            ${entry.problem ? `<p class="entry-meta"><strong>Problem:</strong> ${escapeHtml(entry.problem)}</p>` : ''}
            ${entry.solution ? `<p class="entry-meta"><strong>Solution:</strong> ${escapeHtml(entry.solution)}</p>` : ''}
            ${entry.photo_url ? `<p class="entry-meta"><a class="btn-link" href="${escapeHtml(entry.photo_url)}" target="_blank" rel="noopener noreferrer">View photo evidence</a></p>` : ''}
            <div class="entry-feedback"><strong>Reviewer feedback:</strong> ${escapeHtml(entry.reviewer_comment || 'No feedback yet.')}</div>
          </article>`).join('');
      }

      filter.addEventListener('change', render);

      try {
        entries = await getMyLogbooks(user.id);
        render();
      } catch (error) {
        console.error(error);
        list.innerHTML = '<div class="error-state" role="alert">Unable to load your logbooks. Please refresh and try again.</div>';
      }
    }
