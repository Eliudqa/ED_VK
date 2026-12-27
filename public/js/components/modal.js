import { esc, icons } from '../utils.js';

export function openModal({ title, contentHtml, onMount = null, maxWidth = 520 }) {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');

  backdrop.innerHTML = `
    <div class="modal-sheet" style="max-width:${maxWidth}px;">
      <div class="modal-header">
        <h2 class="modal-title">${esc(title)}</h2>
        <button type="button" class="icon-btn" data-modal-close aria-label="Cerrar">${icons.close}</button>
      </div>
      <div class="modal-body">${contentHtml}</div>
    </div>
  `;

  function close() {
    document.removeEventListener('keydown', onKey);
    backdrop.remove();
  }

  function onKey(e) {
    if (e.key === 'Escape') close();
  }

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop || e.target.closest('[data-modal-close]')) {
      close();
    }
  });

  document.body.appendChild(backdrop);
  document.addEventListener('keydown', onKey);

  if (onMount) onMount(backdrop, close);
  return { backdrop, close };
}

export function confirmDialog({
  title,
  message,
  confirmText = 'Confirmar',
  cancelText = 'Cancelar',
  confirmClass = 'btn-primary',
}) {
  return new Promise((resolve) => {
    let settled = false;
    const { close } = openModal({
      title,
      contentHtml: `
        <p style="margin:0;color:var(--ink-secondary);line-height:1.55;">${esc(message)}</p>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-confirm-no>${esc(cancelText)}</button>
          <button type="button" class="btn ${esc(confirmClass)}" data-confirm-yes>${esc(confirmText)}</button>
        </div>
      `,
      onMount(el, closeFn) {
        el.querySelector('[data-confirm-no]').addEventListener('click', () => {
          settled = true;
          closeFn();
          resolve(false);
        });
        el.querySelector('[data-confirm-yes]').addEventListener('click', () => {
          settled = true;
          closeFn();
          resolve(true);
        });
        el.addEventListener('click', (e) => {
          if (!settled && (e.target === el || e.target.closest('[data-modal-close]'))) {
            settled = true;
            resolve(false);
          }
        });
      },
    });
    // safety if closed via Escape
    const orig = close;
    void orig;
  });
}
