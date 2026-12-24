import { getCurrentUser, getLandingPage } from './logbook_service.js';
import { initMobileNav } from './mobile_nav.js';

const ROLE = document.documentElement.dataset.role;
const SHELL = ROLE === 'student' ? 'student.html' : 'supervisor.html';

const VIEWS = {
  student: {
    dashboard: { template: 'tpl-dashboard', title: 'My Logbook Workspace | Smart Logbook', script: './student_dashboard.js' },
    academic: { template: 'tpl-academic', title: 'My Academic | Smart Logbook', script: './my_academic.js' },
    enrolment: { template: 'tpl-enrolment', title: 'My Enrolment | Smart Logbook', script: './my_enrolment.js' },
    add_logbook: { template: 'tpl-add-logbook', title: 'Add Logbook | Smart Logbook', script: './add_logbook.js' },
    logbooks: { template: 'tpl-logbooks', title: 'My Logbooks | Smart Logbook', script: './my_logbooks.js' },
    status: { template: 'tpl-status', title: 'My Status | Smart Logbook', script: './my_status.js' },
    report: { template: 'tpl-report', title: 'My Report | Smart Logbook', script: './student_report.js' },
    pending: { template: 'tpl-pending', title: 'Account Status | Smart Logbook', script: './pending_approval.js' },
  },
  supervisor: {
    dashboard: { template: 'tpl-dashboard', title: 'Supervisor Workspace | Smart Logbook', script: './supervisor_dashboard.js' },
    logbooks: { template: 'tpl-logbooks', title: 'Student Logbooks | Smart Logbook', script: './supervisor_logbooks.js' },
    review: { template: 'tpl-review', title: 'Supervisor Review | Smart Logbook', script: './review.js' },
    reports: { template: 'tpl-reports', title: 'Evaluation Reports | Smart Logbook', script: './supervisor_reports.js' },
  },
};

const user = await getCurrentUser();
if (!user) {
  window.location.replace('index.html');
} else if (user.role !== ROLE) {
  window.location.replace(getLandingPage(user));
} else {
  const root = document.getElementById('app-root');
  let rendering = false;

  async function renderView() {
    if (rendering) return;
    rendering = true;
    document.documentElement.classList.add('page-resolving');
    const params = new URLSearchParams(window.location.search);
    const requested = params.get('view') || 'dashboard';
    const config = (VIEWS[ROLE] || {})[requested] || VIEWS[ROLE].dashboard;
    const template = document.getElementById(config.template);
    if (template && root) {
      root.replaceChildren(template.content.cloneNode(true));
      document.title = config.title;
      document.body.dataset.view = requested;
      initMobileNav();
      try {
        // Unique query forces top-level setup of the view module to re-run on
        // every mount while shared dependencies stay cached by the browser.
        await import(new URL(`${config.script}?mount=${Date.now()}`, window.location.href).href);
      } catch (error) {
        console.error(`Unable to load view "${requested}":`, error);
      }
    }
    document.documentElement.classList.remove('page-resolving');
    rendering = false;
  }

  // In-app view links switch without a full document reload.
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest?.('a[href]');
    if (!link || link.getAttribute('href') === '#') return;
    const target = new URL(link.href, window.location.href);
    if (target.origin !== window.location.origin || target.pathname !== new URL(SHELL, window.location.href).pathname) return;
    if (target.search === window.location.search && target.hash === window.location.hash) return;
    event.preventDefault();
    window.history.pushState({}, '', `${target.pathname}${target.search}${target.hash}`);
    renderView();
  });

  window.addEventListener('popstate', renderView);
  await renderView();
}
