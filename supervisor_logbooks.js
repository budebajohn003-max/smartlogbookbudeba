import { getCurrentUser, getPendingLogbooks, getAllLogbooks, logoutUser, getLandingPage, escapeHtml, formatDate } from './logbook_service.js';

    const user = await getCurrentUser();
    if (!user) {
      window.location.replace('index.html');
    } else if (user.role !== 'supervisor') {
      window.location.replace(getLandingPage(user));
    } else {
      const rawFilter = new URLSearchParams(window.location.search).get('filter');
      const filter = ['all', 'reviewed', 'pending'].includes(rawFilter) ? rawFilter : 'pending';
      const titles = {
        pending: 'Pending Reviews',
        reviewed: 'My Reviews',
        all: 'All Student Logbooks',
      };
      const subtitles = {
        pending: 'Logbooks waiting for your evaluation. Review the oldest submissions first.',
        reviewed: 'Logbooks you have already reviewed, with your decisions.',
        all: 'All student logbook submissions visible to you for review context.',
      };
      const title = titles[filter];
      document.title = `${title} | Smart Logbook`;
      document.getElementById('title').textContent = title;
      document.getElementById('subtitle').textContent = subtitles[filter];

      const activeLink = document.getElementById(`${filter}-link`);
      if (activeLink) {
        activeLink.className = 'flex items-center space-x-3 px-4 py-3 rounded-lg bg-amber-500/15 text-amber-200 ring-1 ring-amber-400/30 font-medium';
      }

      document.getElementById('logoutBtn').addEventListener('click', async (event) => {
        event.preventDefault();
        await logoutUser();
        window.location.href = 'index.html';
      });

      const list = document.getElementById('logbook-list');
      const countEl = document.getElementById('result-count');

      function statusBadge(status) {
        const s = String(status || 'Pending');
        const cls = s === 'Approved' ? 'bg-emerald-100 text-emerald-700' : s === 'Rejected' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800';
        return `<span class="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${cls}">${escapeHtml(s)}</span>`;
      }

      try {
        let entries;
        if (filter === 'pending') {
          entries = await getPendingLogbooks();
          // oldest first for review queue
          entries = [...entries].sort((a, b) => String(a.date || a.created_at || '').localeCompare(String(b.date || b.created_at || '')));
        } else if (filter === 'reviewed') {
          const all = await getAllLogbooks({ limit: 300 });
          entries = all
            .filter((e) => e.reviewedBy === user.id && e.status !== 'Pending')
            .sort((a, b) => String(b.reviewedAt || b.date || '').localeCompare(String(a.reviewedAt || a.date || '')));
        } else {
          entries = await getAllLogbooks({ limit: 300 });
        }

        countEl.textContent = `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}`;
        const emptyMessages = {
          pending: 'No pending logbooks. You are all caught up.',
          reviewed: 'You have not reviewed any logbooks yet.',
          all: 'No logbooks found.',
        };
        list.innerHTML = entries.length ? entries.map((entry) => `
          <tr class="hover:bg-amber-50/30 transition-colors">
            <td class="px-6 py-4 font-medium text-slate-900">${escapeHtml(entry.studentName)}</td>
            <td class="px-6 py-4 text-slate-600">${escapeHtml(formatDate(entry.date))}</td>
            <td class="px-6 py-4 max-w-sm"><div class="truncate text-slate-600" title="${escapeHtml(entry.activities || '')}">${escapeHtml(entry.activities || '—')}</div></td>
            <td class="px-6 py-4">${statusBadge(entry.status)}</td>
            <td class="px-6 py-4 text-right"><a class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-amber-500 text-white text-xs font-semibold hover:bg-amber-600" href="supervisor.html?view=review&id=${encodeURIComponent(entry.id)}">${filter === 'pending' ? 'Review' : 'View'} <i class="fa-solid fa-arrow-right" aria-hidden="true"></i></a></td>
          </tr>`).join('') : `<tr><td class="px-6 py-8 text-slate-500 text-center" colspan="5">${emptyMessages[filter]}</td></tr>`;
      } catch (error) {
        console.error(error);
        list.innerHTML = '<tr><td class="px-6 py-6 text-red-600" colspan="5">Unable to load logbooks. Please try again.</td></tr>';
      }
    }
