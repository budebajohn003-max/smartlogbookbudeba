import { getCurrentUser, getLogbookById, reviewLogbook, getHomePageForRole, escapeHtml, formatDate } from './logbook_service.js';

const params = new URLSearchParams(window.location.search);
const id = params.get('id');

function showPageMessage(message, type = 'error') {
  const el = document.getElementById('page-status');
  if (!el) return;
  el.textContent = message;
  el.className = `mb-4 rounded-lg border px-4 py-3 text-sm ${type === 'error' ? 'border-red-200 bg-red-50 text-red-700' : 'border-green-200 bg-green-50 text-green-700'}`;
  el.classList.remove('hidden');
}

function setBusy(busy) {
  ['approve-btn', 'reject-btn', 'back-btn'].forEach((id) => {
    const btn = document.getElementById(id);
    if (btn) btn.disabled = busy;
  });
  const approve = document.getElementById('approve-btn');
  const reject = document.getElementById('reject-btn');
  if (approve) approve.textContent = busy ? 'Saving...' : 'APPROVE';
  if (reject) reject.textContent = busy ? 'Saving...' : 'REJECT';
}

async function init() {
  const user = await getCurrentUser();
  if (!user) {
    window.location.replace('index.html');
    return;
  }
  if (user.role !== 'supervisor') {
    // Review/approval is a supervisor-only workflow.
    window.location.replace(getHomePageForRole(user.role));
    return;
  }

  const home = getHomePageForRole(user.role);
  document.getElementById('back-btn')?.addEventListener('click', () => { window.location.href = 'supervisor_dashboard.html'; });

  if (!id) {
    showPageMessage('Missing logbook ID. Please open a logbook from the dashboard.');
    setBusy(true);
    document.getElementById('back-btn')?.removeAttribute('disabled');
    return;
  }

  const setText = (selector, value) => {
    const el = document.querySelector(selector);
    if (el) el.textContent = value || '—';
  };

  try {
    const entry = await getLogbookById(id);
    setText('#entry-student', entry.studentName);
    setText('#entry-date', formatDate(entry.date));
    setText('#entry-location', entry.location || 'No location recorded');
    setText('#entry-activities', entry.activities || '—');
    setText('#entry-problem', entry.problem || 'No problem reported');
    setText('#entry-solution', entry.solution || 'No solution reported');
    document.getElementById('reviewer-comment').value = entry.reviewer_comment || '';

    const photoEl = document.getElementById('entry-photo');
    if (entry.photo_url) {
      const safeUrl = entry.photo_url;
      photoEl.innerHTML = `<a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer" class="block">
        <img src="${escapeHtml(safeUrl)}" alt="Logbook evidence photo" class="max-h-72 rounded-lg border border-gray-200 object-contain">
        <span class="mt-2 block text-xs text-blue-600 underline">Open full image</span>
      </a>`;
    } else {
      photoEl.innerHTML = `<div class="text-center py-6 text-gray-400">
        <svg xmlns="http://www.w3.org/2000/svg" class="mx-auto h-12 w-12 text-gray-300 mb-2" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
        </svg>
        <span class="text-sm block font-medium">No photo was uploaded for this entry.</span>
      </div>`;
    }

    const statusNote = document.getElementById('entry-status-note');
    if (statusNote) {
      statusNote.textContent = `Current status: ${entry.status || 'Pending'}${entry.reviewed_at ? ` (reviewed ${formatDate(String(entry.reviewed_at).slice(0, 10))})` : ''}`;
    }
  } catch (error) {
    console.error('Unable to load logbook:', error);
    showPageMessage(`Unable to load this logbook. ${error.message || 'It may not exist or you may not have access.'}`);
    setBusy(true);
    document.getElementById('back-btn')?.removeAttribute('disabled');
    return;
  }

  async function submitReview(status) {
    const comment = document.getElementById('reviewer-comment').value.trim();
    if (status === 'Rejected' && !comment) {
      showPageMessage('Please add feedback/comment before rejecting a logbook.');
      document.getElementById('reviewer-comment').focus();
      return;
    }
    setBusy(true);
    try {
      const { error } = await reviewLogbook({ id, status, comment });
      if (error) throw new Error(error);
      showPageMessage(`Logbook ${status.toLowerCase()} successfully. Redirecting...`, 'success');
      setTimeout(() => { window.location.href = home; }, 900);
    } catch (error) {
      console.error('Review failed:', error);
      showPageMessage(error.message || 'Unable to save review. Please try again.');
      setBusy(false);
    }
  }

  document.getElementById('approve-btn')?.addEventListener('click', () => submitReview('Approved'));
  document.getElementById('reject-btn')?.addEventListener('click', () => submitReview('Rejected'));
}

init();
