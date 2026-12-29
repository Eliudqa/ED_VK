import { api, setUnauthorizedHandler } from './api.js';
import { isStandalonePwa, showInstallGuide } from './components/installModal.js';
import { esc, icons, showToast } from './utils.js';
import { renderAccount } from './views/account.js';
import { renderCategories } from './views/categories.js';
import { renderLesson } from './views/lesson.js';
import { renderLogin } from './views/login.js';
import { renderMonths } from './views/months.js';
import { renderReview } from './views/review.js';
import { renderSundays } from './views/sundays.js';
import { renderTeachers } from './views/teachers.js';

const appRoot = document.getElementById('app');

let currentUser = null;
let showDemoHint = false;
let pendingReviewCount = 0;
let deferredInstallPrompt = null;
let currentBackHash = null;

// Register Service Worker for installable PWA
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((err) => {
      console.warn('[Lecciones] SW no registrado:', err);
    });
  });
}

// Capture native Android / Desktop Chrome install prompt
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  updateInstallButtons();
});

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  showToast('¡Lecciones instalada en tu dispositivo!', 'success');
  updateInstallButtons();
});

window.addEventListener('online', () => {
  document.getElementById('offline-banner')?.remove();
  showToast('Conexión restablecida.', 'success', 2200);
});

window.addEventListener('offline', () => {
  showOfflineBanner();
});

function showOfflineBanner() {
  if (document.getElementById('offline-banner')) return;
  const bar = document.createElement('div');
  bar.id = 'offline-banner';
  bar.className = 'offline-banner';
  bar.textContent = 'Sin conexión a internet. Algunas funciones no estarán disponibles.';
  document.body.prepend(bar);
}

function updateInstallButtons() {
  const topBtn = document.getElementById('topbar-install-btn');
  if (topBtn) {
    topBtn.style.display = isStandalonePwa() ? 'none' : 'inline-flex';
  }
}

function handleInstallClick() {
  showInstallGuide(deferredInstallPrompt, () => {
    deferredInstallPrompt = null;
    updateInstallButtons();
  });
}

function navigate(hash) {
  if (window.location.hash === hash) {
    route();
  } else {
    window.location.hash = hash;
  }
}

function updateBadge(count) {
  pendingReviewCount = Number(count || 0);
  document.querySelectorAll('[data-review-badge]').forEach((el) => {
    if (pendingReviewCount > 0) {
      el.textContent = pendingReviewCount > 99 ? '99+' : String(pendingReviewCount);
      el.style.display = 'inline-flex';
    } else {
      el.style.display = 'none';
    }
  });
}

function setHeader({ title, subtitle = '', back = null }) {
  currentBackHash = back;
  const titleEl = document.getElementById('topbar-title');
  const subEl = document.getElementById('topbar-subtitle');
  const backBtn = document.getElementById('topbar-back-btn');
  const miniLogo = document.getElementById('topbar-mini-logo');

  if (titleEl) titleEl.textContent = title;
  if (subEl) {
    subEl.textContent = subtitle;
    subEl.style.display = subtitle ? 'block' : 'none';
  }
  if (backBtn) backBtn.style.display = back ? 'inline-flex' : 'none';
  if (miniLogo) miniLogo.style.display = back ? 'none' : 'block';
  document.title = title && title !== 'Lecciones 2027'
    ? `${title} · Lecciones 2027`
    : `Lecciones 2027 — Escuela Dominical ${currentUser?.church_full_name || 'IPUC Villa Katanga'}`;
}

function isAnyLeaderRole(user) {
  return Boolean(user && (user.role === 'lider' || user.role === 'lider_ed'));
}

function roleDisplayName(role) {
  if (role === 'lider') return 'Líder de lecciones';
  if (role === 'lider_ed') return 'Líder ED';
  return 'Maestro';
}

function renderShell(activeSection) {
  const isLeader = isAnyLeaderRole(currentUser);
  const churchFull = currentUser.church_full_name || 'IPUC Villa Katanga';
  const navItems = [
    { key: 'home', label: 'Clases', short: 'Inicio', hash: '#/', icon: icons.home },
    ...(isLeader
      ? [
          { key: 'review', label: 'Por revisar', short: 'Revisar', hash: '#/review', icon: icons.review, badge: true },
          { key: 'teachers', label: 'Maestros', short: 'Maestros', hash: '#/teachers', icon: icons.users },
        ]
      : []),
    { key: 'account', label: 'Mi cuenta', short: 'Cuenta', hash: '#/account', icon: icons.user },
  ];

  appRoot.innerHTML = `
    <div class="app-shell">
      <aside class="sidebar">
        <div class="sidebar-brand">
          <img src="/icons/logo-ipuc.png" alt="${esc(churchFull)}">
          <div>
            <div class="sidebar-brand-title">Lecciones 2027</div>
            <div class="sidebar-brand-sub">Escuela Dominical ${esc(churchFull)}</div>
          </div>
        </div>
        <nav class="sidebar-nav" aria-label="Menú principal">
          ${navItems.map((item) => `
            <button type="button" class="sidebar-link ${activeSection === item.key ? 'active' : ''}" data-nav="${item.hash}">
              ${item.icon}
              <span>${esc(item.label)}</span>
              ${item.badge ? `<span class="side-badge" data-review-badge style="display:${pendingReviewCount > 0 ? 'inline-flex' : 'none'};">${pendingReviewCount}</span>` : ''}
            </button>
          `).join('')}
        </nav>
        <div class="sidebar-user">
          <div class="sidebar-user-name">${esc(currentUser.full_name)}</div>
          <div class="sidebar-user-role">${esc(roleDisplayName(currentUser.role))} · @${esc(currentUser.username)}</div>
          <button type="button" id="sidebar-logout-btn" class="btn btn-danger-outline btn-block btn-sm" style="margin-top:10px;">
            ${icons.logout} Cerrar sesión
          </button>
        </div>
      </aside>

      <div class="shell-body">
        <header class="topbar">
          <div class="topbar-inner">
            <button type="button" id="topbar-back-btn" class="icon-btn" style="display:none;" aria-label="Volver">
              ${icons.back}
            </button>
            <img id="topbar-mini-logo" class="topbar-brand-mini" src="/icons/logo-ipuc.png" alt="${esc(churchFull)}">
            <div class="topbar-title-wrap">
              <h1 id="topbar-title" class="topbar-title">Lecciones 2027</h1>
              <p id="topbar-subtitle" class="topbar-subtitle" style="display:none;"></p>
            </div>
            <div class="topbar-actions">
              <button type="button" id="topbar-install-btn" class="icon-btn" title="Instalar app" aria-label="Instalar app" style="display:${isStandalonePwa() ? 'none' : 'inline-flex'};">
                ${icons.phone}
              </button>
            </div>
          </div>
        </header>

        <main id="main-content" class="main-content"></main>
      </div>

      <nav class="bottom-nav" aria-label="Navegación inferior">
        ${navItems.map((item) => `
          <button type="button" class="nav-item ${activeSection === item.key ? 'active' : ''}" data-nav="${item.hash}">
            ${item.icon}
            <span>${esc(item.short)}</span>
            ${item.badge ? `<span class="nav-badge" data-review-badge style="display:${pendingReviewCount > 0 ? 'inline-flex' : 'none'};">${pendingReviewCount}</span>` : ''}
          </button>
        `).join('')}
      </nav>
    </div>
  `;

  appRoot.querySelector('#sidebar-logout-btn').addEventListener('click', logout);

  appRoot.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => navigate(btn.dataset.nav));
  });

  appRoot.querySelector('#topbar-back-btn')?.addEventListener('click', () => {
    if (currentBackHash) navigate(currentBackHash);
    else navigate('#/');
  });

  appRoot.querySelector('#topbar-install-btn')?.addEventListener('click', handleInstallClick);
}

async function logout() {
  try {
    await api.post('/api/auth/logout', {});
  } catch {
    // ignore network error
  }
  showToast('Sesión cerrada.', 'info');
  showLoginScreen();
}

function showLoginScreen() {
  currentUser = null;
  document.title = 'Iniciar sesión · Lecciones 2027';
  renderLogin(appRoot, {
    showDemoHint,
    onInstallClick: handleInstallClick,
    onLogin(data) {
      currentUser = data.user;
      pendingReviewCount = data.pendingReviewCount || 0;
      window.location.hash = '#/';
      route();
    },
  });
}

setUnauthorizedHandler(() => {
  if (currentUser) {
    showToast('Tu sesión expiró. Vuelve a iniciar sesión.', 'warning');
    showLoginScreen();
  }
});

async function route() {
  if (!currentUser) {
    showLoginScreen();
    return;
  }

  const hash = window.location.hash || '#/';
  const isLeader = isAnyLeaderRole(currentUser);

  try {
    let m;

    if (hash === '#/' || hash === '' || hash === '#') {
      const churchFull = currentUser.church_full_name || 'IPUC Villa Katanga';
      renderShell('home');
      setHeader({ title: 'Lecciones 2027', subtitle: `Escuela Dominical ${churchFull}`, back: null });
      await renderCategories(document.getElementById('main-content'), {
        user: currentUser,
        navigate,
        updateBadge,
      });
    } else if ((m = hash.match(/^#\/category\/(\d+)\/month\/(\d+)$/))) {
      renderShell('home');
      await renderSundays(document.getElementById('main-content'), {
        categoryId: Number(m[1]),
        month: Number(m[2]),
        setHeader,
        navigate,
      });
    } else if ((m = hash.match(/^#\/category\/(\d+)$/))) {
      renderShell('home');
      await renderMonths(document.getElementById('main-content'), {
        categoryId: Number(m[1]),
        setHeader,
        navigate,
      });
    } else if ((m = hash.match(/^#\/lesson\/(\d+)$/))) {
      renderShell('home');
      await renderLesson(document.getElementById('main-content'), {
        lessonId: Number(m[1]),
        user: currentUser,
        setHeader,
        updateBadge,
      });
    } else if (hash === '#/review') {
      if (!isLeader) {
        showToast('Solo la líder puede acceder al panel de revisión.', 'warning');
        navigate('#/');
        return;
      }
      renderShell('review');
      setHeader({ title: 'Por revisar', subtitle: 'Control de lecciones 2027', back: null });
      await renderReview(document.getElementById('main-content'), { navigate, updateBadge });
    } else if (hash === '#/teachers') {
      if (!isLeader) {
        showToast('Solo la líder puede gestionar maestros.', 'warning');
        navigate('#/');
        return;
      }
      renderShell('teachers');
      setHeader({ title: 'Maestros', subtitle: currentUser.role === 'lider_ed' ? 'Consulta de maestros' : 'Cuentas y asignaciones de 2027', back: null });
      await renderTeachers(document.getElementById('main-content'), { user: currentUser });
    } else if (hash === '#/account') {
      renderShell('account');
      setHeader({ title: 'Mi cuenta', subtitle: currentUser.full_name, back: null });
      await renderAccount(document.getElementById('main-content'), {
        user: currentUser,
        onInstallClick: handleInstallClick,
        onLogout() {
          showToast('Sesión cerrada.', 'info');
          showLoginScreen();
        },
      });
    } else {
      navigate('#/');
      return;
    }

    window.scrollTo({ top: 0 });
  } catch (err) {
    const main = document.getElementById('main-content');
    if (main && err.status !== 401) {
      main.innerHTML = `
        <div class="empty-state">
          ${icons.lock}
          <h3>No se pudo abrir esta vista</h3>
          <p>${esc(err.message || 'Ocurrió un error inesperado.')}</p>
          <button type="button" class="btn btn-primary btn-sm" style="margin-top:14px;" id="err-home-btn">Volver al inicio</button>
        </div>
      `;
      main.querySelector('#err-home-btn')?.addEventListener('click', () => navigate('#/'));
    }
  }
}

window.addEventListener('hashchange', route);

async function boot() {
  if (!navigator.onLine) showOfflineBanner();
  try {
    const data = await api.get('/api/auth/me');
    showDemoHint = Boolean(data.showDemoHint);
    if (data.user) {
      currentUser = data.user;
      pendingReviewCount = data.pendingReviewCount || 0;
      await route();
    } else {
      showLoginScreen();
    }
  } catch {
    showLoginScreen();
  }
}

boot();
