import { api } from '../api.js';
import { esc, formatSundayShort, icons, statusBadge } from '../utils.js';

export async function renderCategories(container, { user, navigate, updateBadge }) {
  container.innerHTML = `<div class="loading-block"><div class="boot-spinner"></div> Cargando clases…</div>`;

  const data = await api.get('/api/categories');
  if (typeof updateBadge === 'function') updateBadge(data.pendingReviewCount || 0);

  const isLessonLeader = user.role === 'lider';
  const isLeader = user.role === 'lider' || user.role === 'lider_ed';
  const isEdLeader = user.role === 'lider_ed';
  const totalLessons = data.categories.reduce((acc, c) => acc + c.total, 0);
  const totalApproved = data.categories.reduce((acc, c) => acc + c.aprobadas, 0);
  const totalSubmitted = data.categories.reduce((acc, c) => acc + c.enviadas, 0);
  const totalObs = data.categories.reduce((acc, c) => acc + c.con_observaciones, 0);
  const totalPending = totalLessons - totalApproved;

  const firstName = (user.full_name || '').split(' ')[0] || user.username;
  const churchFull = user.church_full_name || 'IPUC Villa Katanga';

  container.innerHTML = `
    <div class="hero-banner">
      <div class="hero-top">
        <div style="min-width:0;">
          <div class="hero-church-pill">${esc(churchFull)}</div>
          <h2 class="hero-greeting">Hola, ${esc(firstName)}</h2>
          <p class="hero-sub">
            ${isEdLeader
              ? `Supervisión de las ${data.categories.length} clases`
              : (isLessonLeader
                ? `Resumen general de las ${data.categories.length} clases`
                : `Tus lecciones asignadas`)}
          </p>
        </div>
        <img src="/icons/ninos-ed.png" alt="Lucas y Edith · Escuela Dominical" class="hero-kids">
      </div>
      <div class="hero-stats">
        <div class="hero-stat">
          <div class="hero-stat-num">${totalApproved}</div>
          <div class="hero-stat-label">${totalApproved === 1 ? 'Aprobada' : 'Aprobadas'}</div>
        </div>
        <div class="hero-stat">
          <div class="hero-stat-num">${isLeader ? totalSubmitted : totalObs}</div>
          <div class="hero-stat-label">${isLeader ? 'Por revisar' : (totalObs === 1 ? 'Observada' : 'Observadas')}</div>
        </div>
        <div class="hero-stat">
          <div class="hero-stat-num">${totalPending}</div>
          <div class="hero-stat-label">${totalPending === 1 ? 'Pendiente' : 'Pendientes'}</div>
        </div>
      </div>
    </div>

    ${data.nextLesson ? `
      <button type="button" class="quick-call" id="quick-next-btn">
        <div style="min-width:0;">
          <div class="quick-call-label">
            ${isLeader
              ? 'Próxima lección por revisar'
              : (data.nextLesson.estado === 'con_observaciones' ? 'Requiere correcciones' : 'Tu próxima lección pendiente')}
          </div>
          <div class="quick-call-title">${esc(data.nextLesson.tema || 'Sin tema aún')}</div>
          <div class="quick-call-sub">
            ${esc(data.nextLesson.category_name)} · Domingo ${esc(formatSundayShort(data.nextLesson.sunday_date))}
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
          ${statusBadge(data.nextLesson.estado)}
          ${icons.chevronRight}
        </div>
      </button>
    ` : ''}

    <div class="section-header">
      <h3 class="section-title">${isLeader ? `Clases (${data.categories.length})` : 'Mis clases'}</h3>
      <span style="font-size:12.5px;color:var(--ink-muted);">${totalLessons} lecciones</span>
    </div>

    ${data.categories.length === 0 ? `
      <div class="empty-state">
        ${icons.calendar}
        <h3>Aún no tienes domingos asignados</h3>
        <p>Cuando la líder te asigne domingos y clases, aparecerán aquí.</p>
      </div>
    ` : `
      <div class="category-grid">
        ${data.categories.map((cat) => {
          const pct = cat.total > 0 ? Math.round((cat.aprobadas / cat.total) * 100) : 0;
          return `
            <button
              type="button"
              class="category-card"
              style="--cat-color:${esc(cat.color)};"
              data-cat-id="${cat.id}"
            >
              <div class="cat-top">
                <div style="min-width:0;">
                  <h4 class="cat-name">${esc(cat.name)}</h4>
                  <p class="cat-desc">${esc(cat.description)}</p>
                </div>
                <span class="cat-fraction">${cat.aprobadas}/${cat.total}</span>
              </div>
              <div class="progress-track" aria-label="${pct}% aprobadas">
                <div class="progress-fill" style="width:${pct}%;background:${esc(cat.color)};"></div>
              </div>
              <div class="cat-pills">
                <span class="cat-pill"><strong>${cat.aprobadas}</strong> ${cat.aprobadas === 1 ? 'aprobada' : 'aprobadas'}</span>
                <span class="cat-pill"><strong>${cat.pendientes}</strong> ${cat.pendientes === 1 ? 'pendiente' : 'pendientes'}</span>
                ${cat.enviadas > 0 ? `<span class="cat-pill" style="color:var(--st-enviada-fg);"><strong>${cat.enviadas}</strong> ${cat.enviadas === 1 ? 'enviada' : 'enviadas'}</span>` : ''}
                ${cat.con_observaciones > 0 ? `<span class="cat-pill" style="color:var(--st-obs-fg);"><strong>${cat.con_observaciones}</strong> ${cat.con_observaciones === 1 ? 'observada' : 'observadas'}</span>` : ''}
              </div>
            </button>
          `;
        }).join('')}
      </div>
    `}
  `;

  if (isLessonLeader) {
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'btn btn-secondary';
    add.textContent = '+ Crear clase';
    add.style.marginTop = '14px';
    add.addEventListener('click', async () => {
      const name = prompt('Nombre de la nueva clase');
      if (!name?.trim()) return;
      const res = await fetch('/api/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'LeccionesVk' },
        body: JSON.stringify({ name }),
      });
      if (res.ok) location.reload();
      else alert((await res.json()).error || 'No se pudo crear la clase.');
    });
    container.append(add);
  }

  container.querySelector('#quick-next-btn')?.addEventListener('click', () => {
    navigate(`#/lesson/${data.nextLesson.id}`);
  });

  container.querySelectorAll('[data-cat-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      navigate(`#/category/${btn.dataset.catId}`);
    });
  });
}
