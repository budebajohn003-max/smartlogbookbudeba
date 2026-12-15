import { getCurrentUser, getAllLogbooks, logoutUser, getHomePageForRole, escapeHtml, getInitials, formatDate } from './logbook_service.js';

const user = await getCurrentUser();
if (!user) {
  window.location.replace('index.html');
} else if (user.role !== 'supervisor') {
  window.location.replace(getHomePageForRole(user.role));
} else {
  init();
}

function bindIdentity() {
  document.querySelectorAll('[data-user-name]').forEach((el) => { el.textContent = user.fullname || user.email; });
  document.getElementById('logoutBtn')?.addEventListener('click', async (e) => {
    e.preventDefault();
    await logoutUser();
    window.location.href = 'index.html';
  });
}

function inRange(dateStr, from, to) {
  const d = String(dateStr || '').slice(0, 10);
  if (!d) return false;
  return (!from || d >= from) && (!to || d <= to);
}

function setDefaultDates() {
  const to = new Date();
  const from = new Date();
  from.setDate(to.getDate() - 30);
  const fmt = (d) => d.toISOString().slice(0, 10);
  document.getElementById('fromDate').value = fmt(from);
  document.getElementById('toDate').value = fmt(to);
}

function render(entries, from, to) {
  const total = entries.length;
  const pending = entries.filter((e) => e.status === 'Pending').length;
  const approved = entries.filter((e) => e.status === 'Approved').length;
  const rejected = entries.filter((e) => e.status === 'Rejected').length;
  const reviewed = approved + rejected;
  const approvalRate = reviewed ? Math.round((approved / reviewed) * 100) : 0;
  const students = new Set(entries.map((e) => e.userId || e.studentName)).size;
  const myReviewed = entries.filter((e) => e.reviewedBy === user.id && e.status !== 'Pending').length;

  document.getElementById('report-kpis').innerHTML = `
    <div class="bg-white p-5 rounded-xl border border-slate-200 shadow-sm"><p class="text-xs font-semibold text-slate-500 uppercase tracking-wider">Submissions in period</p><p class="text-3xl font-bold text-slate-900 mt-1">${total}</p><p class="text-xs text-slate-500 mt-1">From ${students} student${students === 1 ? '' : 's'}</p></div>
    <div class="bg-white p-5 rounded-xl border border-slate-200 shadow-sm"><p class="text-xs font-semibold text-slate-500 uppercase tracking-wider">Pending review</p><p class="text-3xl font-bold text-amber-600 mt-1">${pending}</p><p class="text-xs text-slate-500 mt-1">Need supervisor decision</p></div>
    <div class="bg-white p-5 rounded-xl border border-slate-200 shadow-sm"><p class="text-xs font-semibold text-slate-500 uppercase tracking-wider">Reviewed outcomes</p><p class="text-3xl font-bold text-slate-900 mt-1">${reviewed}</p><p class="text-xs text-slate-500 mt-1">${approved} approved, ${rejected} rejected</p></div>
    <div class="bg-white p-5 rounded-xl border border-slate-200 shadow-sm"><p class="text-xs font-semibold text-slate-500 uppercase tracking-wider">Approval rate</p><p class="text-3xl font-bold text-slate-900 mt-1">${approvalRate}%</p><p class="text-xs text-slate-500 mt-1">You reviewed ${myReviewed} in this period</p></div>`;

  const statusRows = [
    { label: 'Approved', value: approved, color: 'bg-emerald-500' },
    { label: 'Pending', value: pending, color: 'bg-amber-500' },
    { label: 'Rejected', value: rejected, color: 'bg-rose-500' },
  ];
  document.getElementById('status-breakdown').innerHTML = statusRows.map((r) => {
    const pct = total ? Math.round((r.value / total) * 100) : 0;
    return `<div>
      <div class="flex items-center justify-between text-sm mb-1.5"><span class="font-medium text-slate-700">${r.label}</span><span class="text-slate-500">${r.value} (${pct}%)</span></div>
      <div class="h-2.5 bg-slate-100 rounded-full overflow-hidden"><div class="h-full ${r.color} rounded-full" style="width:${pct}%"></div></div>
    </div>`;
  }).join('');

  const monthMap = new Map();
  entries.forEach((e) => {
    const d = String(e.date || '').slice(0, 10);
    if (!d) return;
    const key = d.slice(0, 7); // YYYY-MM
    monthMap.set(key, (monthMap.get(key) || 0) + 1);
  });
  const months = Array.from(monthMap.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  const max = Math.max(1, ...months.map((m) => m[1]));
  document.getElementById('monthly-breakdown').innerHTML = months.length ? months.map(([month, count]) => {
    const pct = Math.round((count / max) * 100);
    const label = new Date(month + '-01T00:00:00').toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
    return `<div>
      <div class="flex items-center justify-between text-sm mb-1.5"><span class="font-medium text-slate-700">${escapeHtml(label)}</span><span class="text-slate-500">${count}</span></div>
      <div class="h-2.5 bg-slate-100 rounded-full overflow-hidden"><div class="h-full bg-amber-500 rounded-full" style="width:${pct}%"></div></div>
    </div>`;
  }).join('') : '<p class="text-sm text-slate-500">No submissions in this period.</p>';

  document.getElementById('report-summary').innerHTML = total === 0
    ? `No student logbook submissions were found between <strong>${escapeHtml(from)}</strong> and <strong>${escapeHtml(to)}</strong>. Try a wider date range.`
    : `Between <strong>${escapeHtml(from)}</strong> and <strong>${escapeHtml(to)}</strong>, <strong>${total}</strong> logbook ${total === 1 ? 'submission was' : 'submissions were'} recorded from <strong>${students}</strong> ${students === 1 ? 'student' : 'students'}. <strong>${reviewed}</strong> ${reviewed === 1 ? 'has' : 'have'} been reviewed (${approved} approved, ${rejected} rejected) and <strong>${pending}</strong> ${pending === 1 ? 'is' : 'are'} still pending review. Your personal reviews in this period: <strong>${myReviewed}</strong>.`;
}

async function init() {
  bindIdentity();
  setDefaultDates();

  async function generate() {
    const from = document.getElementById('fromDate').value;
    const to = document.getElementById('toDate').value;
    const summary = document.getElementById('report-summary');
    if (!from || !to) { summary.textContent = 'Please select both dates.'; return; }
    if (from > to) { summary.textContent = '"From date" cannot be after "To date".'; return; }
    summary.textContent = 'Generating report…';
    try {
      const all = await getAllLogbooks({ limit: 500 });
      const filtered = all.filter((e) => inRange(e.date, from, to));
      render(filtered, from, to);
    } catch (err) {
      console.error(err);
      summary.innerHTML = `<span class="text-red-600">Unable to load report. ${escapeHtml(err.message || '')}</span>`;
    }
  }

  document.getElementById('generateBtn').addEventListener('click', generate);
  generate();
}
