import { getCurrentUser, fetchLogbookStats, logoutUser, getLandingPage, canStudentViewPortal, escapeHtml, getInitials } from './logbook_service.js';

const user = await getCurrentUser();
if (!user) {
  window.location.replace('index.html');
} else if (user.role !== 'student') {
  window.location.replace(getLandingPage(user));
} else if (!canStudentViewPortal(user)) {
  window.location.replace('student.html?view=pending');
} else {
  init();
}

function bindIdentity() {
  document.querySelectorAll('[data-user-name]').forEach((el) => { el.textContent = user.fullname || user.email; });
  document.querySelectorAll('[data-user-role]').forEach((el) => { el.textContent = user.role; });
  document.querySelectorAll('[data-user-avatar]').forEach((el) => { el.textContent = getInitials(user.fullname || user.email); });
  document.getElementById('logoutBtn')?.addEventListener('click', async (e) => {
    e.preventDefault();
    await logoutUser();
    window.location.href = 'index.html';
  });
}

function setDefaultDates() {
  const to = new Date();
  const from = new Date();
  from.setDate(to.getDate() - 30);
  const fmt = (d) => d.toISOString().slice(0, 10);
  document.getElementById('fromDate').value = fmt(from);
  document.getElementById('toDate').value = fmt(to);
}

function render(stats, fromDate, toDate) {
  const out = document.getElementById('reportOutput');
  const total = Number(stats.total) || 0;
  const pending = Number(stats.byStatus?.Pending) || 0;
  const approved = Number(stats.byStatus?.Approved) || 0;
  const rejected = Number(stats.byStatus?.Rejected) || 0;
  const pct = (n) => (total ? Math.round((n / total) * 100) : 0);
  const monthly = (stats.monthlyData || []);
  const maxMonth = Math.max(1, ...monthly.map((m) => Number(m.count) || 0));

  out.innerHTML = `
    <div class="report-kpis">
      <div class="kpi"><span>My entries</span><strong>${total}</strong></div>
      <div class="kpi"><span>Approved</span><strong>${approved}</strong></div>
      <div class="kpi"><span>Pending</span><strong>${pending}</strong></div>
      <div class="kpi"><span>Rejected</span><strong>${rejected}</strong></div>
    </div>

    <div class="report-block">
      <h3>Status breakdown (my logbooks)</h3>
      <p class="muted" style="margin-bottom:14px;">Period: ${escapeHtml(fromDate)} to ${escapeHtml(toDate)}</p>
      ${[['Approved', approved, 'green'], ['Pending', pending, 'amber'], ['Rejected', rejected, 'rose']].map(([label, value, color]) => `
        <div class="bar-row">
          <div class="bar-label"><span>${label}</span><span>${value} (${pct(value)}%)</span></div>
          <div class="bar-track"><div class="bar-fill ${color}" style="width:${pct(value)}%"></div></div>
        </div>`).join('')}
    </div>

    <div class="report-block">
      <h3>My monthly submissions</h3>
      ${monthly.length ? monthly.map((m) => {
        const count = Number(m.count) || 0;
        const width = Math.round((count / maxMonth) * 100);
        return `<div class="bar-row">
          <div class="bar-label"><span>${escapeHtml(m.month)}</span><span>${count}</span></div>
          <div class="bar-track"><div class="bar-fill blue" style="width:${width}%"></div></div>
        </div>`;
      }).join('') : '<p class="muted">No submissions in this period.</p>'}
    </div>

    <div class="report-block">
      <h3>Personal summary</h3>
      <p class="muted" style="line-height:1.7;">
        You submitted <strong>${total}</strong> ${total === 1 ? 'logbook' : 'logbooks'} in this period.
        ${total === 0 ? 'Try selecting a wider date range or add a new logbook entry.' :
          approved === total ? 'All of your submissions in this period were approved.' :
          ` ${approved} approved, ${pending} pending, and ${rejected} need revision.`}
      </p>
    </div>
  `;
}

function init() {
  bindIdentity();
  setDefaultDates();

  const form = document.getElementById('reportForm');
  const out = document.getElementById('reportOutput');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fromDate = document.getElementById('fromDate').value;
    const toDate = document.getElementById('toDate').value;
    if (!fromDate || !toDate) {
      out.innerHTML = '<div class="msg error">Please select both dates.</div>';
      return;
    }
    if (fromDate > toDate) {
      out.innerHTML = '<div class="msg error">"From date" cannot be after "To date".</div>';
      return;
    }
    out.innerHTML = '<div class="msg">Generating your report…</div>';
    try {
      // Student-scoped only
      const stats = await fetchLogbookStats({ fromDate, toDate, userId: user.id });
      render(stats, fromDate, toDate);
    } catch (err) {
      console.error(err);
      out.innerHTML = `<div class="msg error">Unable to load your report. ${escapeHtml(err.message || 'Please try again.')}</div>`;
    }
  });

  // Auto-generate initial report
  form.dispatchEvent(new Event('submit'));
}
