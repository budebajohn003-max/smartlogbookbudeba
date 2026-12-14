import { fetchLogbookStats, getCurrentUser, getHomePageForRole, escapeHtml } from './logbook_service.js';

const currentUser = await getCurrentUser();
if (!currentUser) {
  window.location.replace('index.html');
} else {
  init();
}

function init() {
  // A student report must always be limited to that student's entries.
  const reportUserId = currentUser.role === 'student' ? currentUser.id : null;

  const form = document.getElementById('reportForm');
  const resultsBox = document.getElementById('resultsPlaceholder');
  const backLink = document.getElementById('backLink');
  const userLabel = document.getElementById('report-user-label');

  if (backLink) backLink.href = getHomePageForRole(currentUser.role);
  if (userLabel) {
    userLabel.textContent = currentUser.role === 'student'
      ? `Showing reports for ${currentUser.fullname || currentUser.email}.`
      : `Showing reports for entries visible to your ${currentUser.role} account.`;
  }

  function renderStats(stats, reportType, fromDate, toDate) {
    const statusEntries = Object.entries(stats.byStatus || {}).filter(([, count]) => count > 0 || ['Pending', 'Approved', 'Rejected'].includes(count));
    const safeType = escapeHtml(reportType);
    const range = fromDate && toDate ? `${escapeHtml(fromDate)} to ${escapeHtml(toDate)}` : 'All dates';

    const statusRows = (statusEntries.length ? statusEntries : [['Pending', 0], ['Approved', 0], ['Rejected', 0]])
      .map(([status, count]) => `<div class="stat-row"><span>${escapeHtml(status)}</span><strong>${Number(count) || 0}</strong></div>`)
      .join('');

    const monthlyRows = (stats.monthlyData || []).length
      ? stats.monthlyData.map((item) => `<div class="stat-row"><span>${escapeHtml(item.month)}</span><strong>${Number(item.count) || 0}</strong></div>`).join('')
      : '<div class="stat-row"><span>No entries in selected range</span><strong>0</strong></div>';

    resultsBox.innerHTML = `
      <div class="results-grid">
        <div class="result-card"><h3>Report Type</h3><p style="font-size:1.1rem;">${safeType}</p></div>
        <div class="result-card"><h3>Date Range</h3><p style="font-size:1rem; font-weight:600;">${range}</p></div>
        <div class="result-card"><h3>Total Entries</h3><p>${Number(stats.total) || 0}</p></div>
        <div class="result-card"><h3>Entries with Activities</h3><p>${Number(stats.activityCount) || 0}</p></div>
      </div>
      <div class="report-section">
        <h4>Status breakdown</h4>
        <div class="report-stats">${statusRows}</div>
      </div>
      <div class="report-section">
        <h4>Monthly entries</h4>
        <div class="report-stats">${monthlyRows}</div>
      </div>
    `;
  }

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fromDate = document.getElementById('fromDate').value;
    const toDate = document.getElementById('toDate').value;
    const reportType = document.getElementById('reportType').value;
    const submitBtn = form.querySelector('button[type="submit"]');

    if (!fromDate || !toDate || !reportType) {
      resultsBox.innerHTML = '<div class="error-box">Please select a from date, to date, and report type.</div>';
      return;
    }
    if (fromDate > toDate) {
      resultsBox.innerHTML = '<div class="error-box">"From Date" cannot be after "To Date".</div>';
      return;
    }

    resultsBox.innerHTML = '<p class="loading">Loading report data…</p>';
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Loading...'; }

    try {
      const stats = await fetchLogbookStats({ fromDate, toDate, userId: reportUserId });
      renderStats(stats, reportType.replace(/_/g, ' '), fromDate, toDate);
    } catch (error) {
      console.error('Error fetching report data:', error);
      resultsBox.innerHTML = `<div class="error-box">Unable to load report data. ${escapeHtml(error.message || 'Please try again.')}</div>`;
    } finally {
      if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'SEARCH'; }
    }
  });
}
