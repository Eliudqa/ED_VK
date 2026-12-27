import { api } from '../api.js';
import { esc } from '../utils.js';

export async function renderMonths(container, { categoryId, setHeader, navigate }) {
  container.innerHTML = `<div class="loading-block"><div class="boot-spinner"></div> Cargando meses…</div>`;

  const data = await api.get(`/api/categories/${categoryId}/months`);
  const cat = data.category;

  setHeader({
    title: cat.name,
    subtitle: `Meses de ${data.year}`,
    back: '#/',
  });

  const totalApproved = data.months.reduce((a, m) => a + m.aprobadas, 0);
  const totalCount = data.months.reduce((a, m) => a + m.total, 0);
  const pct = totalCount > 0 ? Math.round((totalApproved / totalCount) * 100) : 0;

  container.innerHTML = `
    <div class="card" style="border-top:4px solid ${esc(cat.color)};margin-bottom:16px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px;">
        <div>
          <div style="font-size:18px;font-weight:800;">${esc(cat.name)}</div>
          <div style="font-size:13px;color:var(--ink-secondary);">${esc(cat.description)}</div>
        </div>
        <div style="text-align:right;">
          <div style="font-size:20px;font-weight:800;color:${esc(cat.color)};">${totalApproved}/${totalCount}</div>
          <div style="font-size:12px;color:var(--ink-muted);">aprobadas</div>
        </div>
      </div>
      <div class="progress-track">
        <div class="progress-fill" style="width:${pct}%;background:${esc(cat.color)};"></div>
      </div>
    </div>

    <div class="section-header" style="margin-top:8px;">
      <h3 class="section-title">Año ${data.year}</h3>
      <span style="font-size:12.5px;color:var(--ink-muted);">Elige un mes</span>
    </div>

    <div class="month-grid">
      ${data.months.map((m) => {
        const mPct = m.total > 0 ? Math.round((m.aprobadas / m.total) * 100) : 0;
        const done = m.total > 0 && m.aprobadas === m.total;
        return `
          <button
            type="button"
            class="month-card"
            style="--cat-color:${esc(cat.color)};"
            data-month="${m.month}"
          >
            <div class="month-card-top">
              <span class="month-name">${esc(m.name)}</span>
              <span class="month-count ${done ? 'complete' : ''}">${m.aprobadas}/${m.total}</span>
            </div>
            <div class="progress-track" style="height:6px;">
              <div class="progress-fill" style="width:${mPct}%;background:${done ? '#16A34A' : esc(cat.color)};"></div>
            </div>
            <div class="month-meta">
              <span>${m.aprobadas}/${m.total} aprobadas</span>
              ${m.enviadas > 0 ? `<span style="color:var(--st-enviada-fg);font-weight:700;">· ${m.enviadas} env.</span>` : ''}
              ${m.con_observaciones > 0 ? `<span style="color:var(--st-obs-fg);font-weight:700;">· ${m.con_observaciones} obs.</span>` : ''}
            </div>
          </button>
        `;
      }).join('')}
    </div>
  `;

  container.querySelectorAll('[data-month]').forEach((btn) => {
    btn.addEventListener('click', () => {
      navigate(`#/category/${cat.id}/month/${btn.dataset.month}`);
    });
  });
}
