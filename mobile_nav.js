/**
 * Mobile sidebar toggle.
 * Works with:
 *  - custom ".sidebar" layout (student pages, uses .open/.show CSS classes)
 *  - Tailwind sidebar layout (supervisor/admin pages, toggles utility classes)
 */
(function initMobileNav() {
  const menuToggle = document.getElementById('menuToggle');
  const sidebar = document.getElementById('sidebar');
  const overlay = document.getElementById('sidebarOverlay');
  const closeBtn = document.getElementById('sidebarClose');
  if (!menuToggle || !sidebar || !overlay) return;

  const isTailwind = !sidebar.classList.contains('sidebar');
  const mq = window.matchMedia('(max-width: 900px)');

  function setOpen(open) {
    if (isTailwind) {
      // Tailwind drawer: on mobile show as fixed overlay panel
      if (open) {
        sidebar.classList.remove('hidden');
        sidebar.classList.add('flex', 'fixed', 'inset-y-0', 'left-0', 'z-50');
        sidebar.style.width = sidebar.style.width || 'min(82vw, 18rem)';
        overlay.classList.remove('hidden');
        overlay.classList.add('block');
        document.body.style.overflow = 'hidden';
        menuToggle.setAttribute('aria-expanded', 'true');
        if (closeBtn) closeBtn.focus({ preventScroll: true });
      } else {
        overlay.classList.add('hidden');
        overlay.classList.remove('block');
        document.body.style.overflow = '';
        menuToggle.setAttribute('aria-expanded', 'false');
        if (mq.matches) {
          sidebar.classList.add('hidden');
          sidebar.classList.remove('flex', 'fixed', 'inset-y-0', 'left-0', 'z-50');
          sidebar.style.width = '';
        } else {
          // desktop: restore original tailwind layout
          sidebar.classList.remove('hidden', 'fixed', 'inset-y-0', 'left-0', 'z-50');
          sidebar.classList.add('flex');
          sidebar.style.width = '';
        }
      }
    } else {
      // Custom CSS sidebar
      if (open) {
        sidebar.classList.add('open');
        overlay.classList.add('show');
        document.body.classList.add('sidebar-open');
        menuToggle.setAttribute('aria-expanded', 'true');
        sidebar.setAttribute('aria-hidden', 'false');
        if (closeBtn) closeBtn.focus({ preventScroll: true });
      } else {
        sidebar.classList.remove('open');
        overlay.classList.remove('show');
        document.body.classList.remove('sidebar-open');
        menuToggle.setAttribute('aria-expanded', 'false');
        if (mq.matches) sidebar.setAttribute('aria-hidden', 'true');
        else sidebar.removeAttribute('aria-hidden');
      }
    }
  }

  function isOpen() {
    if (isTailwind) return !overlay.classList.contains('hidden') && mq.matches && !sidebar.classList.contains('hidden');
    return sidebar.classList.contains('open');
  }

  menuToggle.addEventListener('click', () => setOpen(!isOpen()));
  if (closeBtn) closeBtn.addEventListener('click', () => { setOpen(false); menuToggle.focus({ preventScroll: true }); });
  overlay.addEventListener('click', () => { setOpen(false); menuToggle.focus({ preventScroll: true }); });

  sidebar.querySelectorAll('a.nav-item, nav a, nav button').forEach((el) => {
    el.addEventListener('click', () => { if (mq.matches) setOpen(false); });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen()) { setOpen(false); menuToggle.focus({ preventScroll: true }); }
  });

  function handleChange() {
    // Reset to the correct baseline for the current viewport
    if (isTailwind) {
      overlay.classList.add('hidden');
      overlay.classList.remove('block');
      document.body.style.overflow = '';
      menuToggle.setAttribute('aria-expanded', 'false');
      if (mq.matches) {
        sidebar.classList.add('hidden');
        sidebar.classList.remove('flex', 'fixed', 'inset-y-0', 'left-0', 'z-50');
        sidebar.style.width = '';
      } else {
        // desktop: restore to original state (hidden on base, md:flex shows it)
        sidebar.classList.remove('fixed', 'inset-y-0', 'left-0', 'z-50');
        if (!sidebar.classList.contains('hidden')) sidebar.classList.add('hidden');
        if (!sidebar.classList.contains('md:flex')) sidebar.classList.add('md:flex');
        sidebar.style.width = '';
      }
    } else {
      sidebar.classList.remove('open');
      overlay.classList.remove('show');
      document.body.classList.remove('sidebar-open');
      menuToggle.setAttribute('aria-expanded', 'false');
      if (mq.matches) sidebar.setAttribute('aria-hidden', 'true');
      else sidebar.removeAttribute('aria-hidden');
    }
  }

  if (mq.addEventListener) mq.addEventListener('change', handleChange); else mq.addListener(handleChange);
  handleChange();
})();
