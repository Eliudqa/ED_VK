import { api } from '../api.js';
import {
  esc,
  formatSundayLong,
  getDayAndMonthShort,
  icons,
  statusBadge,
} from '../utils.js';

export async function renderSundays(container, { categoryId, month, setHeader, navigate }) {
  container.innerHTML = `<div class="loading-block"><div class="boot-spinner"></div> Cargando domingos…</div>`;

  const data = await api.get(`/api/categories/${categoryId}/months/${month}/lessons`);
  const cat = data.category;

  setHeader({
    title: `${data.monthName} ${data.year}`,
    subtitle: cat.name,
    back: `#/category/${cat.id}`,
  });

  const approved = data.lessons.filter((l) => l.estado === 'aprobada').length;

  container.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:14px;">
      <div style="display:flex;align-items:center;gap:8px;">
        <span style="width:11px;height:11px;border-radius:50%;background:${esc(cat.color)};display:inline-block;"></span>
        <span style="font-size:14px;font-weight:700;color:var(--ink-secondary);">${esc(cat.name)}</span>
      </div>
      <span class="cat-fraction">${approved}/${data.lessons.length} aprobadas</span>
    </div>

    <div class="sunday-list">
      ${data.lessons.map((l) => {
        const dm = getDayAndMonthShort(l.sunday_date);
        const hasTema = Boolean((l.tema || '').trim());
        return `
          <button type="button" class="sunday-row" data-lesson-id="${l.id}">
            <div class="date-chip" style="background:${esc(cat.color)}18;color:${esc(cat.color)};">
              <span class="date-chip-day">${dm.day}</span>
              <span class="date-chip-mon">${esc(dm.monthShort)}</span>
            </div>
            <div class="sunday-body">
              <div class="sunday-date-label">${esc(formatSundayLong(l.sunday_date))}</div>
              <div class="sunday-theme ${hasTema ? '' : 'empty'}">
                ${hasTema ? esc(l.tema) : 'Sin tema escrito aún'}
              </div>
              <div class="sunday-meta">
                ${statusBadge(l.estado)}
                <span class="meta-tag">
                  ${icons.user}
                  ${l.maestro_name ? esc(l.maestro_name) : '<em style="color:var(--ink-muted);">Sin asignar</em>'}
                </span>
                ${l.photos_count > 0 ? `
                  <span class="meta-tag" title="Fotos adjuntas">
                    ${icons.image} ${l.photos_count}
                  </span>
                ` : ''}
              </div>
            </div>
            <span style="color:var(--ink-muted);flex-shrink:0;">${icons.chevronRight}</span>
          </button>
        `;
      }).join('')}
    </div>
  `;

  container.querySelectorAll('[data-lesson-id]').forEach((row) => {
    row.addEventListener('click', () => {
      navigate(`#/lesson/${row.dataset.lessonId}`);
    });
  });
}
