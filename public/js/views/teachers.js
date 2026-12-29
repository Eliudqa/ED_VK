import { api } from '../api.js';
import { confirmDialog, openModal } from '../components/modal.js';
import {
  esc,
  formatSundayShort,
  icons,
  MONTH_NAMES,
  MONTH_SHORT,
  showToast,
  statusBadge,
} from '../utils.js';

export async function renderTeachers(container, { user = null } = {}) {
  const canManage = user?.role === 'lider';
  let teachers = [];
  let categories = [];

  async function load() {
    container.innerHTML = `<div class="loading-block"><div class="boot-spinner"></div> Cargando maestros…</div>`;
    const data = await api.get('/api/teachers');
    teachers = data.teachers;
    categories = data.categories;
    render();
  }

  function render() {
    const activeCount = teachers.filter((t) => t.active).length;

    container.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px;">
        <div>
          <div style="font-size:14px;color:var(--ink-secondary);">
            <strong>${activeCount}</strong> activos de ${teachers.length} maestros
          </div>
        </div>
        ${canManage ? `
          <button type="button" id="new-teacher-btn" class="btn btn-primary btn-sm">
            ${icons.plus} Nuevo maestro
          </button>
        ` : ''}
      </div>

      ${teachers.length === 0 ? `
        <div class="empty-state">
          ${icons.users}
          <h3>Aún no hay maestros</h3>
          <p>${canManage ? 'Crea la primera cuenta de maestro y asígnale domingos de 2027.' : 'Cuando los maestros se registren o sean creados, aparecerán aquí.'}</p>
        </div>
      ` : teachers.map((t) => `
        <div class="teacher-card ${t.active ? '' : 'inactive'}">
          <div class="teacher-top">
            <div style="min-width:0;">
              <h3 class="teacher-name">${esc(t.full_name)}</h3>
              <div class="teacher-user">Usuario: <strong>${esc(t.username)}</strong></div>
            </div>
            <span class="status-badge ${t.active ? 'status-aprobada' : 'status-borrador'}">
              ${t.active ? 'Activo' : 'Desactivado'}
            </span>
          </div>

          <div class="teacher-stats">
            <span class="stat-pill"><strong>${t.assigned_count}</strong> ${t.assigned_count === 1 ? 'asignado' : 'asignados'}</span>
            <span class="stat-pill"><strong>${t.approved_count}</strong> ${t.approved_count === 1 ? 'aprobada' : 'aprobadas'}</span>
            ${t.submitted_count > 0 ? `<span class="stat-pill" style="color:var(--st-enviada-fg);"><strong>${t.submitted_count}</strong> ${t.submitted_count === 1 ? 'enviada' : 'enviadas'}</span>` : ''}
            ${t.observed_count > 0 ? `<span class="stat-pill" style="color:var(--st-obs-fg);"><strong>${t.observed_count}</strong> ${t.observed_count === 1 ? 'observada' : 'observadas'}</span>` : ''}
          </div>

          ${canManage ? `
            <div class="teacher-actions">
              <button type="button" class="btn btn-primary btn-sm" data-assign="${t.id}">
                ${icons.calendar} Asignar domingos
              </button>
              <button type="button" class="btn btn-secondary btn-sm" data-edit="${t.id}">
                Editar / Clave
              </button>
              <button type="button" class="btn ${t.active ? 'btn-danger-outline' : 'btn-success'} btn-sm" data-toggle="${t.id}">
                ${t.active ? 'Desactivar' : 'Reactivar'}
              </button>
            </div>
          ` : ''}
        </div>
      `).join('')}
    `;

    container.querySelector('#new-teacher-btn')?.addEventListener('click', openCreateModal);

    container.querySelectorAll('[data-edit]').forEach((btn) => {
      const t = teachers.find((x) => x.id === Number(btn.dataset.edit));
      if (t) btn.addEventListener('click', () => openEditModal(t));
    });

    container.querySelectorAll('[data-assign]').forEach((btn) => {
      const t = teachers.find((x) => x.id === Number(btn.dataset.assign));
      if (t) btn.addEventListener('click', () => openAssignModal(t));
    });

    container.querySelectorAll('[data-toggle]').forEach((btn) => {
      const t = teachers.find((x) => x.id === Number(btn.dataset.toggle));
      if (!t) return;
      btn.addEventListener('click', async () => {
        const nextActive = !t.active;
        const ok = await confirmDialog({
          title: nextActive ? 'Reactivar maestro' : 'Desactivar maestro',
          message: nextActive
            ? `¿Permitir que ${t.full_name} vuelva a iniciar sesión?`
            : `¿Desactivar a ${t.full_name}? Su sesión se cerrará de inmediato y no podrá entrar hasta reactivarlo.`,
          confirmText: nextActive ? 'Reactivar' : 'Desactivar',
          confirmClass: nextActive ? 'btn-success' : 'btn-danger',
        });
        if (!ok) return;
        try {
          await api.put(`/api/teachers/${t.id}`, { active: nextActive });
          showToast(nextActive ? 'Maestro reactivado.' : 'Maestro desactivado.', 'info');
          load();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  }

  function openCreateModal() {
    openModal({
      title: 'Crear cuenta de maestro',
      contentHtml: `
        <form id="create-teacher-form">
          <div id="ct-err" class="form-error" style="display:none;"></div>
          <div class="field">
            <label for="ct-name">Nombre completo</label>
            <input id="ct-name" class="input" type="text" placeholder="Ej. María López" required>
          </div>
          <div class="field">
            <label for="ct-user">Usuario (sin espacios)</label>
            <input id="ct-user" class="input" type="text" autocapitalize="none" autocorrect="off" placeholder="Ej. maria.lopez" required>
            <div class="field-hint">Solo minúsculas, números, punto o guion (3–32 caracteres).</div>
          </div>
          <div class="field">
            <label for="ct-pass">Contraseña inicial</label>
            <input id="ct-pass" class="input" type="text" placeholder="Mínimo 6 caracteres" required>
            <div class="field-hint">El maestro podrá cambiarla después en “Mi cuenta”.</div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" data-modal-close>Cancelar</button>
            <button type="submit" class="btn btn-primary">Crear cuenta</button>
          </div>
        </form>
      `,
      onMount(el, close) {
        const form = el.querySelector('#create-teacher-form');
        const errBox = el.querySelector('#ct-err');
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          errBox.style.display = 'none';
          const btn = form.querySelector('[type="submit"]');
          btn.disabled = true;
          try {
            await api.post('/api/teachers', {
              full_name: el.querySelector('#ct-name').value.trim(),
              username: el.querySelector('#ct-user').value.trim().toLowerCase(),
              password: el.querySelector('#ct-pass').value,
            });
            showToast('Cuenta de maestro creada.', 'success');
            close();
            load();
          } catch (err) {
            errBox.textContent = err.message;
            errBox.style.display = 'block';
          } finally {
            btn.disabled = false;
          }
        });
      },
    });
  }

  function openEditModal(teacher) {
    openModal({
      title: `Editar a ${teacher.full_name}`,
      contentHtml: `
        <form id="edit-teacher-form">
          <div id="et-err" class="form-error" style="display:none;"></div>
          <div class="field">
            <label for="et-name">Nombre completo</label>
            <input id="et-name" class="input" type="text" value="${esc(teacher.full_name)}" required>
          </div>
          <div class="field">
            <label for="et-pass">Nueva contraseña (opcional)</label>
            <input id="et-pass" class="input" type="text" placeholder="Déjalo vacío para mantener la actual">
            <div class="field-hint">Si la cambias, la sesión actual del maestro se cerrará.</div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" data-modal-close>Cancelar</button>
            <button type="submit" class="btn btn-primary">Guardar</button>
          </div>
        </form>
      `,
      onMount(el, close) {
        const form = el.querySelector('#edit-teacher-form');
        const errBox = el.querySelector('#et-err');
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          errBox.style.display = 'none';
          const btn = form.querySelector('[type="submit"]');
          btn.disabled = true;
          try {
            const payload = { full_name: el.querySelector('#et-name').value.trim() };
            const newPass = el.querySelector('#et-pass').value;
            if (newPass) payload.new_password = newPass;
            await api.put(`/api/teachers/${teacher.id}`, payload);
            showToast('Datos actualizados.', 'success');
            close();
            load();
          } catch (err) {
            errBox.textContent = err.message;
            errBox.style.display = 'block';
          } finally {
            btn.disabled = false;
          }
        });
      },
    });
  }

  function openAssignModal(teacher) {
    let mode = 'months'; // 'months' | 'sundays'
    let selectedCatId = categories[0]?.id || '';
    const selectedMonths = new Set();
    let sundaysMonth = 1;
    let sundaysData = [];
    const checkedIds = new Set();

    openModal({
      title: `Asignar domingos · ${teacher.full_name}`,
      maxWidth: 580,
      contentHtml: `
        <div class="tabs" style="margin-bottom:14px;">
          <button type="button" class="tab-btn active" data-amode="months">Por mes(es)</button>
          <button type="button" class="tab-btn" data-amode="sundays">Domingos individuales</button>
        </div>

        <div class="field">
          <label for="as-cat">Clase</label>
          <select id="as-cat" class="select">
            ${categories.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}
          </select>
        </div>

        <div id="panel-months">
          <div class="field">
            <label>Selecciona uno o varios meses de 2027</label>
            <div class="month-toggle-grid">
              ${MONTH_SHORT.map((ms, i) => `
                <button type="button" class="month-toggle" data-m="${i + 1}">${esc(ms)}</button>
              `).join('')}
            </div>
            <div class="field-hint">Si no eliges meses, puedes pulsar “Todo el año” para asignar los 52 domingos de esta clase.</div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" id="assign-all-year">Todo el año (52)</button>
            <button type="button" class="btn btn-primary" id="assign-months-save">Asignar meses</button>
          </div>
        </div>

        <div id="panel-sundays" style="display:none;">
          <div class="field">
            <label for="as-month-filter">Mes</label>
            <select id="as-month-filter" class="select">
              ${MONTH_NAMES.map((mn, i) => `<option value="${i + 1}">${esc(mn)} 2027</option>`).join('')}
            </select>
          </div>
          <div id="as-sundays-wrap" class="assign-sunday-list"></div>
          <div class="modal-footer">
            <button type="button" class="btn btn-danger-outline btn-sm" id="unassign-selected">Quitar asignación</button>
            <button type="button" class="btn btn-primary" id="assign-selected">Asignar seleccionados</button>
          </div>
        </div>
      `,
      onMount(el, close) {
        const catSel = el.querySelector('#as-cat');
        const monthSel = el.querySelector('#as-month-filter');
        const pMonths = el.querySelector('#panel-months');
        const pSundays = el.querySelector('#panel-sundays');
        const listWrap = el.querySelector('#as-sundays-wrap');

        async function loadSundays() {
          listWrap.innerHTML = `<div class="loading-block" style="padding:18px;">Cargando…</div>`;
          const res = await api.get(
            `/api/teachers/${teacher.id}/assignments?category_id=${selectedCatId}&month=${sundaysMonth}`
          );
          sundaysData = res.lessons;
          checkedIds.clear();
          listWrap.innerHTML = sundaysData.map((l) => `
            <label class="assign-sunday-item">
              <input type="checkbox" value="${l.id}">
              <div style="flex:1;min-width:0;">
                <div style="font-weight:700;">Domingo ${esc(formatSundayShort(l.sunday_date))}</div>
                <div style="font-size:12px;color:var(--ink-secondary);">
                  Actual: ${l.maestro_name ? esc(l.maestro_name) : 'Sin asignar'}
                  ${l.maestro_id === teacher.id ? ' <strong style="color:var(--brand);">(ya asignado)</strong>' : ''}
                </div>
              </div>
              ${statusBadge(l.estado)}
            </label>
          `).join('');
          listWrap.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
            cb.addEventListener('change', () => {
              const id = Number(cb.value);
              if (cb.checked) checkedIds.add(id);
              else checkedIds.delete(id);
            });
          });
        }

        el.querySelectorAll('[data-amode]').forEach((btn) => {
          btn.addEventListener('click', () => {
            mode = btn.dataset.amode;
            el.querySelectorAll('[data-amode]').forEach((b) => b.classList.toggle('active', b === btn));
            pMonths.style.display = mode === 'months' ? 'block' : 'none';
            pSundays.style.display = mode === 'sundays' ? 'block' : 'none';
            if (mode === 'sundays') loadSundays();
          });
        });

        catSel.addEventListener('change', () => {
          selectedCatId = Number(catSel.value);
          if (mode === 'sundays') loadSundays();
        });

        monthSel.addEventListener('change', () => {
          sundaysMonth = Number(monthSel.value);
          loadSundays();
        });

        el.querySelectorAll('.month-toggle').forEach((btn) => {
          btn.addEventListener('click', () => {
            const m = Number(btn.dataset.m);
            if (selectedMonths.has(m)) {
              selectedMonths.delete(m);
              btn.classList.remove('selected');
            } else {
              selectedMonths.add(m);
              btn.classList.add('selected');
            }
          });
        });

        el.querySelector('#assign-months-save').addEventListener('click', async () => {
          if (!selectedMonths.size) {
            showToast('Elige al menos un mes o pulsa “Todo el año”.', 'warning');
            return;
          }
          try {
            const res = await api.post('/api/assignments', {
              maestro_id: teacher.id,
              category_id: Number(selectedCatId),
              months: Array.from(selectedMonths),
            });
            showToast(`${res.updated} domingos asignados a ${teacher.full_name}.`, 'success');
            close();
            load();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });

        el.querySelector('#assign-all-year').addEventListener('click', async () => {
          const ok = await confirmDialog({
            title: 'Asignar todo el año',
            message: `¿Asignar los 52 domingos de esta clase a ${teacher.full_name}?`,
            confirmText: 'Sí, asignar 52',
          });
          if (!ok) return;
          try {
            const res = await api.post('/api/assignments', {
              maestro_id: teacher.id,
              category_id: Number(selectedCatId),
              months: [],
            });
            showToast(`${res.updated} domingos asignados.`, 'success');
            close();
            load();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });

        el.querySelector('#assign-selected').addEventListener('click', async () => {
          if (!checkedIds.size) {
            showToast('Marca al menos un domingo.', 'warning');
            return;
          }
          try {
            const res = await api.post('/api/assignments', {
              maestro_id: teacher.id,
              lesson_ids: Array.from(checkedIds),
            });
            showToast(`${res.updated} domingo(s) asignado(s).`, 'success');
            await loadSundays();
            render();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });

        el.querySelector('#unassign-selected').addEventListener('click', async () => {
          if (!checkedIds.size) {
            showToast('Marca al menos un domingo.', 'warning');
            return;
          }
          try {
            const res = await api.post('/api/assignments', {
              maestro_id: null,
              lesson_ids: Array.from(checkedIds),
            });
            showToast(`${res.updated} domingo(s) liberado(s).`, 'info');
            await loadSundays();
            render();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      },
    });
  }

  await load();
}
