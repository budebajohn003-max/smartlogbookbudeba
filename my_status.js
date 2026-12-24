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
      document.getElementById('logoutBtn').addEventListener('click', async (event) => { event.preventDefault(); await logoutUser(); window.location.href = 'index.html'; });

      const summaryEl = document.getElementById('summary');
      const listEl = document.getElementById('status-list');
      const buttons = Array.from(document.querySelectorAll('.filter-btn'));
      let entries = [];
      let activeFilter = 'all';

      function statusPill(status) {
        const s = String(status || 'Pending').toLowerCase();
        const cls = s === 'approved' ? 'approved' : s === 'rejected' ? 'rejected' : 'pending';
        return `<span class="status-pill ${cls}">${escapeHtml(status || 'Pending')}</span>`;
      }

      function render() {
        const visible = activeFilter === 'all' ? entries : entries.filter((e) => e.status === activeFilter);
        const count = (status) => entries.filter((entry) => entry.status === status).length;
        summaryEl.innerHTML = [
          { label: 'Total', value: entries.length },
          { label: 'Pending', value: count('Pending') },
          { label: 'Approved', value: count('Approved') },
          { label: 'Rejected', value: count('Rejected') },
        ].map((item) => `<div class="status-card"><span>${item.label}</span><strong>${item.value}</strong></div>`).join('');

        listEl.innerHTML = visible.length ? `
          <table class="data-table">
            <thead><tr><th>Date</th><th>Activities</th><th>Status</th><th>Feedback</th></tr></thead>
            <tbody>
              ${visible.map((entry) => `
                <tr>
                  <td>${escapeHtml(formatDate(entry.date))}</td>
                  <td>${escapeHtml((entry.activities || '').slice(0, 80))}${(entry.activities || '').length > 80 ? '…' : ''}</td>
                  <td>${statusPill(entry.status)}</td>
                  <td class="muted">${escapeHtml(entry.reviewer_comment || 'Awaiting reviewer feedback')}</td>
                </tr>`).join('')}
            </tbody>
          </table>` : `<div class="empty-state">${entries.length ? 'No entries match this filter.' : 'You have no submitted logbooks yet. <a class="btn-link" href="student.html?view=add_logbook">Add one now</a>.'}</div>`;
      }

      buttons.forEach((btn) => btn.addEventListener('click', () => {
        activeFilter = btn.dataset.filter;
        buttons.forEach((b) => b.classList.toggle('active', b === btn));
        render();
      }));

      try {
        entries = await getMyLogbooks(user.id);
        render();
      } catch (error) {
        console.error(error);
        listEl.innerHTML = '<div class="error-state" role="alert">Unable to load your status. Please refresh and try again.</div>';
      }
    }
