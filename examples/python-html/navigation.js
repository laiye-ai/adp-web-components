// Highlight the section currently visible in the document without changing scrolling.
const sidebar = document.querySelector('.docs-nav');
const topnav = document.querySelector('.topnav');
const header = document.querySelector('.topbar');
const backend = location.pathname.endsWith('/backend.html');
const sectionLinks = [...(sidebar?.querySelectorAll('a[href^="#"]') || [])]
  .map(link => ({ link, section: document.getElementById(link.hash.slice(1)) }))
  .filter(item => item.section);

function setCurrent(link, value) {
  if (value) link.setAttribute('aria-current', value);
  else link.removeAttribute('aria-current');
}

// The frontend navigation entry represents the current page, including demos.
if (!backend) {
  const frontendLink = topnav?.querySelector('a[href="#overview"]');
  if (frontendLink) setCurrent(frontendLink, 'page');
}

function updateNavigation() {
  if (!sectionLinks.length) return;
  const threshold = (header?.getBoundingClientRect().bottom || 0) + 40;
  let current = sectionLinks[0];
  for (const item of sectionLinks) {
    if (item.section.getBoundingClientRect().top <= threshold) current = item;
    else break;
  }
  const root = document.documentElement;
  if (window.scrollY > 0 && window.innerHeight + window.scrollY >= root.scrollHeight - 2) {
    current = sectionLinks[sectionLinks.length - 1];
  }
  for (const item of sectionLinks) setCurrent(item.link, item === current ? 'location' : null);
  if (!backend) {
    const playground = document.querySelector('.topbar-cta[href="#playground"]');
    if (playground) setCurrent(playground,
      ['playground', 'document-demo', 'review-demo'].includes(current.section.id) ? 'location' : null);
  }
  if (backend && topnav) {
    for (const link of topnav.querySelectorAll('a[href^="#"]')) {
      setCurrent(link, link.hash.slice(1) === current.section.id ? 'location' : null);
    }
  }
}

let scheduled = false;
function scheduleUpdate() {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(() => { scheduled = false; updateNavigation(); });
}
window.addEventListener('scroll', scheduleUpdate, { passive: true });
window.addEventListener('resize', scheduleUpdate, { passive: true });
window.addEventListener('hashchange', scheduleUpdate);
window.addEventListener('pageshow', scheduleUpdate);
if (typeof ResizeObserver !== 'undefined') {
  const content = document.querySelector('.doc-content');
  if (content) new ResizeObserver(scheduleUpdate).observe(content);
}
updateNavigation();
