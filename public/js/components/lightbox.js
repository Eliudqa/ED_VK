import { esc, formatBytes, icons } from '../utils.js';

export function openLightbox(photos, startIndex = 0, { canDelete = false, onDelete = null } = {}) {
  if (!photos || !photos.length) return;

  let index = Math.max(0, Math.min(startIndex, photos.length - 1));
  let scale = 1;
  let tx = 0;
  let ty = 0;
  let isDragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let lastPinchDist = null;
  let lastTap = 0;

  const overlay = document.createElement('div');
  overlay.className = 'lightbox';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Visor de fotos');

  function applyTransform() {
    const img = overlay.querySelector('.lightbox-img');
    const lbl = overlay.querySelector('.zoom-label');
    if (img) {
      img.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
    }
    if (lbl) lbl.textContent = `${Math.round(scale * 100)}%`;
  }

  function resetZoom() {
    scale = 1;
    tx = 0;
    ty = 0;
    applyTransform();
  }

  function setZoom(next) {
    scale = Math.max(1, Math.min(5, next));
    if (scale === 1) {
      tx = 0;
      ty = 0;
    }
    applyTransform();
  }

  function render() {
    const photo = photos[index];
    overlay.innerHTML = `
      <div class="lightbox-bar">
        <div class="lightbox-info">
          <div class="lightbox-title">${esc(photo.original_name || 'Foto de lección')}</div>
          <div class="lightbox-counter">${index + 1} de ${photos.length} · ${formatBytes(photo.size_bytes)}</div>
        </div>
        <a class="lightbox-btn" href="${esc(photo.url)}" download="${esc(photo.original_name || 'foto.jpg')}" title="Descargar">
          ${icons.download}
        </a>
        ${canDelete && onDelete ? `<button type="button" class="lightbox-btn" data-action="delete" title="Eliminar foto" style="background:rgba(190,56,72,0.55);border-color:rgba(255,255,255,0.28);">${icons.trash}</button>` : ''}
        <button type="button" class="lightbox-btn" data-action="close" aria-label="Cerrar">${icons.close}</button>
      </div>
      <div class="lightbox-stage">
        ${photos.length > 1 ? `<button type="button" class="lightbox-nav prev" data-action="prev" aria-label="Anterior">‹</button>` : ''}
        <img class="lightbox-img" src="${esc(photo.url)}" alt="${esc(photo.original_name || 'Foto de lección')}">
        ${photos.length > 1 ? `<button type="button" class="lightbox-nav next" data-action="next" aria-label="Siguiente">›</button>` : ''}
      </div>
      <div class="lightbox-controls">
        <button type="button" class="lightbox-btn" data-action="zoom-out" aria-label="Alejar">−</button>
        <span class="zoom-label">100%</span>
        <button type="button" class="lightbox-btn" data-action="zoom-in" aria-label="Acercar">+</button>
        <button type="button" class="lightbox-btn" data-action="zoom-reset">Restablecer</button>
      </div>
    `;
    scale = 1;
    tx = 0;
    ty = 0;
    bindStage();
  }

  function close() {
    document.removeEventListener('keydown', onKeyDown);
    document.body.style.overflow = '';
    overlay.remove();
  }

  function goPrev() {
    if (photos.length <= 1) return;
    index = (index - 1 + photos.length) % photos.length;
    render();
  }

  function goNext() {
    if (photos.length <= 1) return;
    index = (index + 1) % photos.length;
    render();
  }

  function onKeyDown(e) {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowLeft') goPrev();
    else if (e.key === 'ArrowRight') goNext();
    else if (e.key === '+' || e.key === '=') setZoom(scale + 0.5);
    else if (e.key === '-') setZoom(scale - 0.5);
    else if (e.key === '0') resetZoom();
  }

  function bindStage() {
    const stage = overlay.querySelector('.lightbox-stage');
    if (!stage) return;

    stage.addEventListener('wheel', (e) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.35 : -0.35;
      setZoom(scale + delta);
    }, { passive: false });

    stage.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      const now = Date.now();
      if (now - lastTap < 280) {
        setZoom(scale > 1.2 ? 1 : 2.5);
        lastTap = 0;
        return;
      }
      lastTap = now;
      if (scale <= 1) return;
      isDragging = true;
      dragStartX = e.clientX - tx;
      dragStartY = e.clientY - ty;
      stage.classList.add('dragging');
      stage.setPointerCapture?.(e.pointerId);
    });

    stage.addEventListener('pointermove', (e) => {
      if (!isDragging) return;
      tx = e.clientX - dragStartX;
      ty = e.clientY - dragStartY;
      applyTransform();
    });

    const stopDrag = () => {
      isDragging = false;
      stage.classList.remove('dragging');
    };
    stage.addEventListener('pointerup', stopDrag);
    stage.addEventListener('pointercancel', stopDrag);

    // Pinch-to-zoom for touch devices
    stage.addEventListener('touchstart', (e) => {
      if (e.touches.length === 2) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        lastPinchDist = Math.hypot(dx, dy);
      }
    }, { passive: true });

    stage.addEventListener('touchmove', (e) => {
      if (e.touches.length === 2 && lastPinchDist) {
        e.preventDefault();
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.hypot(dx, dy);
        setZoom(scale * (dist / lastPinchDist));
        lastPinchDist = dist;
      }
    }, { passive: false });

    stage.addEventListener('touchend', () => {
      lastPinchDist = null;
    });
  }

  overlay.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === 'close') close();
    else if (action === 'prev') goPrev();
    else if (action === 'next') goNext();
    else if (action === 'zoom-in') setZoom(scale + 0.5);
    else if (action === 'zoom-out') setZoom(scale - 0.5);
    else if (action === 'zoom-reset') resetZoom();
    else if (action === 'delete' && onDelete) {
      const removed = await onDelete(photos[index]);
      if (removed) {
        photos.splice(index, 1);
        if (!photos.length) close();
        else {
          index = Math.min(index, photos.length - 1);
          render();
        }
      }
    }
  });

  document.body.style.overflow = 'hidden';
  document.body.appendChild(overlay);
  document.addEventListener('keydown', onKeyDown);
  render();
}
