import { openModal } from './modal.js';

export function isStandalonePwa() {
  return window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

export function isIosDevice() {
  return /iphone|ipad|ipod/i.test(window.navigator.userAgent);
}

export function showInstallGuide(deferredPrompt, onInstalled = null) {
  if (isStandalonePwa()) {
    openModal({
      title: 'Ya está instalada',
      contentHtml: `
        <p style="margin:0;color:var(--ink-secondary);">
          <strong>Lecciones Vk</strong> ya está instalada en tu dispositivo y lista para usar como aplicación.
        </p>
        <div class="modal-footer">
          <button type="button" class="btn btn-primary" data-modal-close>Entendido</button>
        </div>
      `,
    });
    return;
  }

  if (deferredPrompt) {
    deferredPrompt.prompt();
    deferredPrompt.userChoice.then((choice) => {
      if (choice.outcome === 'accepted' && onInstalled) onInstalled();
    }).catch(() => {});
    return;
  }

  const ios = isIosDevice();
  openModal({
    title: 'Instalar Lecciones Vk',
    contentHtml: ios ? `
      <p style="margin:0 0 12px;color:var(--ink-secondary);">
        En <strong>iPhone o iPad (Safari)</strong> sigue estos pasos para agregarla a tu pantalla de inicio:
      </p>
      <div class="install-steps">
        <div class="install-step">
          <span class="install-step-num">1</span>
          <div>Abre esta página en <strong>Safari</strong> y pulsa el botón <strong>Compartir</strong> (cuadro con flecha hacia arriba).</div>
        </div>
        <div class="install-step">
          <span class="install-step-num">2</span>
          <div>Desliza hacia abajo y elige <strong>“Agregar a pantalla de inicio”</strong>.</div>
        </div>
        <div class="install-step">
          <span class="install-step-num">3</span>
          <div>Pulsa <strong>“Agregar”</strong> arriba a la derecha. ¡Listo! Se abrirá como una app propia.</div>
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-primary" data-modal-close>Entendido</button>
      </div>
    ` : `
      <p style="margin:0 0 12px;color:var(--ink-secondary);">
        En <strong>Android (Chrome)</strong> o computadora puedes instalarla como una app:
      </p>
      <div class="install-steps">
        <div class="install-step">
          <span class="install-step-num">1</span>
          <div>Pulsa el menú de tres puntos <strong>⋮</strong> en la esquina superior derecha del navegador.</div>
        </div>
        <div class="install-step">
          <span class="install-step-num">2</span>
          <div>Elige <strong>“Instalar aplicación”</strong> o <strong>“Agregar a pantalla principal”</strong>.</div>
        </div>
        <div class="install-step">
          <span class="install-step-num">3</span>
          <div>Confirma pulsando <strong>“Instalar”</strong>. Aparecerá el ícono de Lecciones Vk junto a tus apps.</div>
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-primary" data-modal-close>Entendido</button>
      </div>
    `,
  });
}
