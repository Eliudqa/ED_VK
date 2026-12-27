import { api } from '../api.js';
import {
  esc,
  formatSundayShort,
  getDayAndMonthShort,
  icons,
  statusBadge,
} from '../utils.js';

export async function renderReview(container, { navigate, updateBadge }) {
  let estado = 'enviada';
  let categoryId = '';
  let maestroId = '';

  async function load() {
    container.innerHTML = `<div class="loading-block"><div class="boot-spinner"></div> Cargando panel de revisión…</div>`;

    const qs = new URLSearchParams({ estado });
    if (categoryId) qs.set('category_id', categoryId);
    if (maestroId) qs.set('maestro_id', maestroId);

    const data = await api.get(`/api/review?${qs.toString()}`);
    if (typeof updateBadge === 'function') updateBadge(data.counts.enviada || 0);

    const tabs = [
      { key: 'enviada', label: 'Por revisar', count: data.counts.enviada },
      { key: 'con_observaciones', label: 'Con obs.', count: data.counts.con_observaciones },
      { key: 'aprobada', label: 'Aprobadas', count: data.counts.aprobada },
      { key: 'todas', label: 'Todas', count: data.counts.enviada + data.counts.con_observaciones + data.counts.aprobada + data.counts.borrador },
    ];

    container.innerHTML = `
      <div class="tabs" role="tablist">
        ${tabs.map((t) => `
          <button type="button" class="tab-btn ${estado === t.key ? 'active' : ''}" data-tab="${t.key}">
            ${esc(t.label)} <span class="tab-count">${t.count}</span>
          </button>
        `).join('')}
      </div>

      <div class="filters-row">
        <select id="filter-category" class="select" aria-label="Filtrar por categoría">
          <option value="">Todas las categorías</option>
          ${data.categories.map((c) => `
            <option value="${c.id}" ${String(categoryId) === String(c.id) ? 'selected' : ''}>${esc(c.name)}</option>
          `).join('')}
        </select>

        <select id="filter-maestro" class="select" aria-label="Filtrar por maestro">
          <option value="">Todos los maestros</option>
          ${data.teachers.map((t) => `
            <option value="${t.id}" ${String(maestroId) === String(t.id) ? 'selected' : ''}>${esc(t.full_name)}</option>
          `).join('')}
        </select>
      </div>

      ${data.lessons.length === 0 ? `
        <div class="empty-state">
          ${icons.review}
          <h3>${estado === 'enviada' ? '¡Todo al día!' : 'Sin resultados'}</h3>
          <p>${estado === 'enviada'
            ? 'No hay lecciones pendientes de revisión con los filtros seleccionados.'
            : 'Prueba cambiando la categoría o el maestro.'}</p>
        </div>
      ` : `
        <div class="sunday-list">
          ${data.lessons.map((l) => {
            const dm = getDayAndMonthShort(l.sunday_date);
            const hasTema = Boolean((l.tema || '').trim());
            return `
              <button type="button" class="sunday-row" data-lesson-id="${l.id}">
                <div class="date-chip" style="background:${esc(l.category_color)}18;color:${esc(l.category_color)};">
                  <span class="date-chip-day">${dm.day}</span>
                  <span class="date-chip-mon">${esc(dm.monthShort)}</span>
                </div>
                <div class="sunday-body">
                  <div class="sunday-date-label" style="color:${esc(l.category_color)};font-weight:700;">
                    ${esc(l.category_name)} · ${esc(formatSundayShort(l.sunday_date))}
                  </div>
                  <div class="sunday-theme ${hasTema ? '' : 'empty'}">
                    ${hasTema ? esc(l.tema) : 'Sin tema escrito aún'}
                  </div>
                  <div class="sunday-meta">
                    ${statusBadge(l.estado)}
                    <span class="meta-tag">${icons.user} ${l.maestro_name ? esc(l.maestro_name) : 'Sin asignar'}</span>
                    ${l.photos_count > 0 ? `<span class="meta-tag">${icons.image} ${l.photos_count}</span>` : ''}
                  </div>
                </div>
                <span style="color:var(--ink-muted);flex-shrink:0;">${icons.chevronRight}</span>
              </button>
            `;
          }).join('')}
        </div>
      `}
    `;

    container.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        estado = btn.dataset.tab;
        load();
      });
    });
    container.querySelector('#filter-category')?.addEventListener('change', (e) => {
      categoryId = e.target.value;
      load();
    });
    container.querySelector('#filter-maestro')?.addEventListener('change', (e) => {
      maestroId = e.target.value;
      load();
    });
    container.querySelectorAll('[data-lesson-id]').forEach((row) => {
      row.addEventListener('click', () => {
        navigate(`#/lesson/${row.dataset.lessonId}`);
      });
    });
  }

  await load();
}
