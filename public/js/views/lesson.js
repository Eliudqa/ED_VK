import { api } from '../api.js';
import { openLightbox } from '../components/lightbox.js';
import { confirmDialog } from '../components/modal.js';
import {
  compressImage,
  esc,
  formatBytes,
  formatDateTime,
  formatSundayLong,
  icons,
  showToast,
  STATUS_INFO,
  statusBadge,
} from '../utils.js';

const TEXT_FIELDS = [
  { key: 'tema', label: '1. Tema', type: 'input', placeholder: 'Ej. Dios creó un mundo maravilloso' },
  { key: 'objetivo', label: '2. Objetivo', type: 'textarea', placeholder: '¿Qué aprenderán los niños en esta lección?' },
  { key: 'versiculo_memoria', label: '3. Versículo de memoria', type: 'textarea', placeholder: 'Texto bíblico y cita…' },
  { key: 'bases_biblicas', label: '4. Bases bíblicas', type: 'input', placeholder: 'Ej. Génesis 1:1-31' },
  { key: 'motivacion', label: '5. Motivación', type: 'textarea', placeholder: 'Dinámica, canto o pregunta para captar la atención…' },
  { key: 'desarrollo', label: '6. Desarrollo', type: 'textarea', tall: true, placeholder: 'Explicación paso a paso de la historia o enseñanza bíblica…' },
  { key: 'conclusion', label: '7. Conclusión', type: 'textarea', placeholder: 'Cierre y aplicación práctica para la vida diaria…' },
  { key: 'evaluacion', label: '8. Evaluación', type: 'textarea', placeholder: 'Preguntas, juego o repaso final…' },
  { key: 'trabajo_manual', label: '9. Trabajo manual', type: 'textarea', placeholder: 'Actividad manual o creativa relacionada…' },
  { key: 'ayudas_didacticas', label: '10. Ayudas didácticas', type: 'textarea', placeholder: 'Materiales, láminas, títeres, cartulinas…' },
];

export async function renderLesson(container, { lessonId, user, setHeader, updateBadge }) {
  container.innerHTML = `<div class="loading-block"><div class="boot-spinner"></div> Cargando lección…</div>`;

  const data = await api.get(`/api/lessons/${lessonId}`);
  if (typeof updateBadge === 'function') updateBadge(data.pendingReviewCount || 0);

  let lesson = data.lesson;
  const teachers = data.teachers || [];
  const isLeader = user.role === 'lider';
  const isEdLeader = user.role === 'lider_ed';
  let dirty = false;

  const filledTextCount = () => TEXT_FIELDS.filter((f) => (lesson[f.key] || '').trim().length > 0).length;
  const canEditContent = () => isLeader || (!isEdLeader && (lesson.estado === 'borrador' || lesson.estado === 'con_observaciones'));

  // Smart default mode: open "Fotos" if lesson already has photos and no text fields filled
  let leaderEditing = false;
  let uploadMode = (lesson.photos.length > 0 && filledTextCount() === 0) ? 'photos' : 'manual';

  setHeader({
    title: lesson.tema ? lesson.tema : 'Lección',
    subtitle: `${lesson.category_name} · ${formatSundayLong(lesson.sunday_date)}`,
    back: `#/category/${lesson.category_id}/month/${lesson.month}`,
  });

  function snapshotInputsIntoState() {
    container.querySelectorAll('[data-field]').forEach((el) => {
      lesson[el.dataset.field] = el.value;
    });
    if (isLeader) {
      const obsEl = container.querySelector('#obs-input');
      if (obsEl) lesson.observaciones_lider = obsEl.value;
      const mEl = container.querySelector('#assign-maestro-select');
      if (mEl) lesson.maestro_id = mEl.value ? Number(mEl.value) : null;
    }
  }

  function render() {
    const editable = isLeader ? leaderEditing : canEditContent();
    const obsText = (lesson.observaciones_lider || '').trim();
    const textCount = filledTextCount();
    const photoCount = lesson.photos.length;

    const statusStripHtml = (() => {
      if (isEdLeader) {
        return `
          <div class="status-strip info">
            <img src="/icons/ninos-ed.png" alt="Escuela Dominical" class="status-strip-img">
            <div class="status-strip-body">
              <div class="status-strip-title">${icons.book} Modo supervisión</div>
              <div class="status-strip-sub">Aquí puedes revisar toda la información de la lección.</div>
            </div>
          </div>`;
      }
      if (lesson.estado === 'aprobada') {
        return `
          <div class="status-strip success">
            <img src="/icons/ninos-ed.png" alt="Escuela Dominical" class="status-strip-img">
            <div class="status-strip-body">
              <div class="status-strip-title">${icons.check} Aprobada</div>
              <div class="status-strip-sub">${isLeader
                ? 'Modo lectura para el maestro · puedes editar o reabrir si lo necesitas.'
                : '¡Excelente trabajo! Esta lección está en modo lectura.'}</div>
            </div>
          </div>`;
      }
      if (lesson.estado === 'enviada' && !isLeader) {
        return `
          <div class="status-strip info">
            <img src="/icons/ninos-ed.png" alt="Escuela Dominical" class="status-strip-img">
            <div class="status-strip-body">
              <div class="status-strip-title">${icons.send} Enviada a revisión</div>
              <div class="status-strip-sub">Esperando respuesta de la líder. Está en modo lectura.</div>
            </div>
          </div>`;
      }
      if (lesson.estado === 'con_observaciones' && !isLeader) {
        return `
          <div class="status-strip warning">
            <img src="/icons/ninos-ed.png" alt="Escuela Dominical" class="status-strip-img">
            <div class="status-strip-body">
              <div class="status-strip-title">${icons.message} Observaciones de la líder</div>
              <div class="status-strip-sub">${obsText ? esc(obsText) : 'Revisa la lección y vuelve a enviarla.'}</div>
            </div>
          </div>`;
      }
      return '';
    })();

    const fieldHtml = (f) => {
      const val = lesson[f.key] || '';
      if (!editable) {
        return `
          <div class="field">
            <label>${esc(f.label)}</label>
            <div class="readonly-value ${val.trim() ? '' : 'empty'}">${val.trim() ? esc(val) : 'Sin contenido'}</div>
          </div>`;
      }
      if (f.type === 'input') {
        return `
          <div class="field">
            <label for="f-${f.key}">${esc(f.label)}</label>
            <input id="f-${f.key}" data-field="${f.key}" class="input" type="text" value="${esc(val)}" placeholder="${esc(f.placeholder)}">
          </div>`;
      }
      return `
        <div class="field">
          <label for="f-${f.key}">${esc(f.label)}</label>
          <textarea id="f-${f.key}" data-field="${f.key}" class="textarea ${f.tall ? 'tall' : ''}" placeholder="${esc(f.placeholder)}">${esc(val)}</textarea>
        </div>`;
    };

    const photosGalleryHtml = photoCount === 0
      ? `<div style="padding:18px;text-align:center;color:var(--ink-muted);background:var(--surface-muted);border-radius:12px;font-size:13.5px;">
           Esta lección no tiene fotos.
         </div>`
      : `<div class="photo-grid">
           ${lesson.photos.map((p, idx) => `
             <div class="photo-thumb" data-photo-idx="${idx}">
               <img src="${esc(p.url)}" alt="${esc(p.original_name)}" loading="lazy">
               <div class="photo-thumb-overlay">
                 <span>${formatBytes(p.size_bytes)}</span>
                 <span>Zoom</span>
               </div>
               ${editable ? `
                 <button type="button" class="photo-del-btn" data-delete-photo="${p.id}" aria-label="Eliminar foto" title="Eliminar foto">
                   ${icons.trash}
                 </button>
               ` : ''}
             </div>
           `).join('')}
         </div>`;

    const actionBarHtml = editable ? `
      <div class="lesson-action-bar">
        <button type="button" id="save-draft-btn" class="btn btn-secondary">
          ${icons.save} ${isLeader ? 'Guardar cambios' : 'Guardar borrador'}
        </button>
        ${!isLeader ? `
          <button type="button" id="submit-lesson-btn" class="btn btn-primary">
            ${icons.send} Enviar a revisión
          </button>
        ` : ''}
      </div>
    ` : '';

    // Main content card: dynamic 2-option switch when editing, clean read-only view when locked/submitted
    const contentSectionHtml = editable ? `
      <div class="card">
        <div class="section-header" style="margin-top:0;margin-bottom:8px;">
          <h3 class="section-title">${isLeader ? 'Editar contenido' : '¿Cómo quieres subir la lección?'}</h3>
          <span id="autosave-note" class="autosave-note ${dirty ? 'dirty' : ''}">
            ${dirty ? 'Cambios sin guardar' : 'Elige una opción'}
          </span>
        </div>

        <div class="upload-mode-grid" role="tablist" aria-label="Método para subir la lección">
          <button
            type="button"
            class="upload-mode-card ${uploadMode === 'manual' ? 'active' : ''}"
            data-upload-mode="manual"
            role="tab"
            aria-selected="${uploadMode === 'manual'}"
          >
            ${icons.book}
            <strong>Escribir lección</strong>
            <span>${textCount > 0 ? `${textCount}/10 campos` : 'Campo por campo'}</span>
          </button>

          <button
            type="button"
            class="upload-mode-card ${uploadMode === 'photos' ? 'active' : ''}"
            data-upload-mode="photos"
            role="tab"
            aria-selected="${uploadMode === 'photos'}"
          >
            ${icons.camera}
            <strong>Subir fotos</strong>
            <span>${photoCount > 0 ? `${photoCount} ${photoCount === 1 ? 'foto subida' : 'fotos subidas'}` : 'Hoja escrita o impresa'}</span>
          </button>
        </div>

        <p class="upload-mode-hint">Puedes usar solo una opción, o cambiar entre ambas si quieres combinar texto y fotos.</p>

        ${uploadMode === 'manual' ? `
          <div id="mode-manual-panel">
            ${fieldHtml(TEXT_FIELDS[0])}
            ${fieldHtml(TEXT_FIELDS[1])}
            <div class="lesson-grid-2">
              ${fieldHtml(TEXT_FIELDS[2])}
              ${fieldHtml(TEXT_FIELDS[3])}
            </div>
            ${fieldHtml(TEXT_FIELDS[4])}
            ${fieldHtml(TEXT_FIELDS[5])}
            ${fieldHtml(TEXT_FIELDS[6])}
            ${fieldHtml(TEXT_FIELDS[7])}
            <div class="lesson-grid-2">
              ${fieldHtml(TEXT_FIELDS[8])}
              ${fieldHtml(TEXT_FIELDS[9])}
            </div>
          </div>
        ` : `
          <div id="mode-photos-panel">
            <div class="field" style="margin-bottom:16px;">
              <label for="f-tema">Tema o título (opcional)</label>
              <input id="f-tema" data-field="tema" class="input" type="text" value="${esc(lesson.tema || '')}" placeholder="Ej. El arca de Noé — para identificarla en la lista">
            </div>

            <div class="photo-actions">
              <label class="photo-upload-btn" for="camera-input">
                ${icons.camera}
                <span>Tomar foto</span>
              </label>
              <input id="camera-input" type="file" accept="image/*" capture="environment" style="display:none;">

              <label class="photo-upload-btn" for="gallery-input">
                ${icons.gallery}
                <span>Elegir de la galería</span>
              </label>
              <input id="gallery-input" type="file" accept="image/*" multiple style="display:none;">
            </div>
            <div id="upload-status" style="display:none;"></div>

            ${photosGalleryHtml}
          </div>
        `}

        ${actionBarHtml}
      </div>
    ` : `
      ${isLeader ? `<button type="button" id="leader-edit-btn" class="btn btn-secondary" style="margin-bottom:12px;">Editar contenido</button>` : ''}
      ${(textCount > 0 || photoCount === 0) ? `
        <div class="card">
          <div class="section-header" style="margin-top:0;">
            <h3 class="section-title">Contenido de la lección</h3>
            ${isEdLeader ? '' : '<span class="autosave-note">Modo lectura</span>'}
          </div>
          ${textCount === 0
            ? `<div style="font-size:14px;color:var(--ink-muted);">Esta lección fue subida mediante fotos.</div>`
            : `${fieldHtml(TEXT_FIELDS[0])}
               ${fieldHtml(TEXT_FIELDS[1])}
               <div class="lesson-grid-2">
                 ${fieldHtml(TEXT_FIELDS[2])}
                 ${fieldHtml(TEXT_FIELDS[3])}
               </div>
               ${fieldHtml(TEXT_FIELDS[4])}
               ${fieldHtml(TEXT_FIELDS[5])}
               ${fieldHtml(TEXT_FIELDS[6])}
               ${fieldHtml(TEXT_FIELDS[7])}
               <div class="lesson-grid-2">
                 ${fieldHtml(TEXT_FIELDS[8])}
                 ${fieldHtml(TEXT_FIELDS[9])}
               </div>`}
        </div>
      ` : ''}

      ${photoCount > 0 ? `
        <div class="card">
          <div class="section-header" style="margin-top:0;">
            <h3 class="section-title">Fotos de la lección (${photoCount})</h3>
            <span style="font-size:12px;color:var(--ink-muted);">Toca una foto para ampliar</span>
          </div>
          ${photosGalleryHtml}
        </div>
      ` : ''}
    `;

    container.innerHTML = `
      <div class="lesson-header-card" style="--cat-color:${esc(lesson.category_color)};">
        <div class="lesson-header-top">
          <span class="lesson-cat-tag">${esc(lesson.category_name)}</span>
          ${statusBadge(lesson.estado)}
        </div>
        <h2 class="lesson-date-heading">${esc(formatSundayLong(lesson.sunday_date))}</h2>
        <div style="font-size:13.5px;color:var(--ink-secondary);margin-top:4px;">
          ${lesson.tema ? esc(lesson.tema) : '<em>Sin tema escrito aún</em>'}
        </div>

        <div class="lesson-meta-grid">
          <div>
            <strong>Maestro responsable:</strong>
            ${isLeader ? `
              <div style="margin-top:5px;">
                <select id="assign-maestro-select" class="select" style="min-height:38px;font-size:14px;">
                  <option value="">— Sin asignar —</option>
                  ${teachers.map((t) => `
                    <option value="${t.id}" ${lesson.maestro_id === t.id ? 'selected' : ''}>
                      ${esc(t.full_name)}${t.active ? '' : ' (inactivo)'}
                    </option>
                  `).join('')}
                </select>
              </div>
            ` : `<span>${lesson.maestro_name ? esc(lesson.maestro_name) : 'Sin asignar'}</span>`}
          </div>
          <div>
            <strong>Última edición:</strong><br>
            <span>${esc(formatDateTime(lesson.updated_at))}${lesson.updated_by_name ? ` por <strong>${esc(lesson.updated_by_name)}</strong>` : ''}</span>
          </div>
        </div>
      </div>

      ${statusStripHtml}

      ${contentSectionHtml}

      <div class="card">
        <div class="section-header" style="margin-top:0;">
          <h3 class="section-title">Observaciones de la líder</h3>
          ${statusBadge(lesson.estado)}
        </div>

        ${isLeader ? `
          <div class="field">
            <textarea
              id="obs-input"
              class="textarea"
              placeholder="Escribe aquí tus observaciones, sugerencias o felicidades para el maestro…"
            >${esc(lesson.observaciones_lider || '')}</textarea>
            <div class="field-hint">Solo la líder puede escribir observaciones, devolver o aprobar la lección.</div>
          </div>

          <div class="lesson-action-bar">
            <button type="button" id="save-obs-btn" class="btn btn-secondary">
              ${icons.save} Guardar texto
            </button>
            <button type="button" id="observe-btn" class="btn btn-warning">
              ${icons.message} Devolver con observaciones
            </button>
            ${lesson.estado !== 'aprobada' ? `
              <button type="button" id="approve-btn" class="btn btn-success">
                ${icons.check} Revisado · Aprobar
              </button>
            ` : `
              <button type="button" id="reopen-btn" class="btn btn-danger-outline">
                ${icons.unlock} Reabrir lección
              </button>
            `}
          </div>
        ` : `
          <div class="readonly-value ${obsText ? '' : 'empty'}">
            ${obsText ? esc(obsText) : 'La líder aún no ha dejado observaciones.'}
          </div>
        `}
      </div>

      <div class="card">
        <div class="section-header" style="margin-top:0;">
          <h3 class="section-title">Historial de cambios</h3>
        </div>
        ${lesson.history.length === 0 ? `
          <div style="font-size:13.5px;color:var(--ink-muted);">Aún no hay cambios de estado registrados.</div>
        ` : `
          <div class="history-list">
            ${lesson.history.map((h) => {
              const fromLabel = h.from_status ? (STATUS_INFO[h.from_status]?.label || h.from_status) : 'Inicio';
              return `
                <div class="history-item">
                  <div class="history-head">
                    <span>${esc(fromLabel)} →</span>
                    ${statusBadge(h.to_status)}
                  </div>
                  ${h.note ? `<div class="history-note">${esc(h.note)}</div>` : ''}
                  <div class="history-meta">${esc(h.user_name || 'Sistema')} · ${esc(formatDateTime(h.created_at))}</div>
                </div>
              `;
            }).join('')}
          </div>
        `}
      </div>
    `;

    bindEvents();
  }

  function collectFormPayload() {
    snapshotInputsIntoState();
    const payload = {};
    for (const f of TEXT_FIELDS) {
      payload[f.key] = lesson[f.key] || '';
    }
    if (isLeader) {
      payload.observaciones_lider = lesson.observaciones_lider || '';
      payload.maestro_id = lesson.maestro_id ? Number(lesson.maestro_id) : null;
    }
    return payload;
  }

  async function saveChanges({ silent = false } = {}) {
    const payload = collectFormPayload();
    const res = await api.put(`/api/lessons/${lesson.id}`, payload);
    lesson = res.lesson;
    dirty = false;
    setHeader({
      title: lesson.tema ? lesson.tema : 'Lección',
      subtitle: `${lesson.category_name} · ${formatSundayLong(lesson.sunday_date)}`,
      back: `#/category/${lesson.category_id}/month/${lesson.month}`,
    });
    if (!silent) {
      showToast('Cambios guardados.', 'success');
      render();
    }
    return lesson;
  }

  async function deletePhoto(photo) {
    const ok = await confirmDialog({
      title: 'Eliminar foto',
      message: `¿Seguro que deseas eliminar "${photo.original_name}"?`,
      confirmText: 'Eliminar',
      confirmClass: 'btn-danger',
    });
    if (!ok) return false;
    snapshotInputsIntoState();
    try {
      await api.del(`/api/photos/${photo.id}`);
      lesson.photos = lesson.photos.filter((p) => p.id !== photo.id);
      showToast('Foto eliminada.', 'info');
      render();
      return true;
    } catch (err) {
      showToast(err.message, 'error');
      return false;
    }
  }

  async function handleFiles(fileList) {
    if (!fileList || !fileList.length) return;
    const files = Array.from(fileList);
    const statusBox = container.querySelector('#upload-status');
    statusBox.style.display = 'flex';
    statusBox.className = 'upload-progress';

    snapshotInputsIntoState();
    if (dirty) {
      try {
        await saveChanges({ silent: true });
      } catch (err) {
        showToast(err.message, 'error');
      }
    }

    let uploaded = 0;
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      statusBox.innerHTML = `<div class="boot-spinner" style="width:18px;height:18px;border-width:2px;"></div>
        <span>Optimizando y subiendo foto ${i + 1} de ${files.length}…</span>`;
      try {
        const { blob, fileName } = await compressImage(file);
        const res = await api.uploadPhoto(lesson.id, blob, fileName);
        lesson.photos.push(res.photo);
        uploaded++;
      } catch (err) {
        showToast(`Error con "${file.name}": ${err.message}`, 'error', 4500);
      }
    }

    statusBox.style.display = 'none';
    if (uploaded > 0) {
      showToast(
        uploaded === 1 ? 'Foto subida y optimizada.' : `${uploaded} fotos subidas y optimizadas.`,
        'success'
      );
      render();
    }
  }

  function bindEvents() {
    // Switch between "Escribir lección" and "Subir fotos" without losing edits
    container.querySelector('#leader-edit-btn')?.addEventListener('click', () => {
      leaderEditing = true;
      render();
    });

    container.querySelectorAll('[data-upload-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextMode = btn.dataset.uploadMode;
        if (nextMode === uploadMode) return;
        snapshotInputsIntoState();
        uploadMode = nextMode;
        render();
      });
    });

    const noteEl = container.querySelector('#autosave-note');
    container.querySelectorAll('[data-field], #obs-input').forEach((el) => {
      el.addEventListener('input', () => {
        dirty = true;
        if (noteEl && canEditContent()) {
          noteEl.textContent = 'Cambios sin guardar';
          noteEl.classList.add('dirty');
        }
      });
    });

    container.querySelector('#assign-maestro-select')?.addEventListener('change', async () => {
      try {
        await saveChanges({ silent: true });
        showToast('Maestro asignado actualizado.', 'success');
        render();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    container.querySelector('#save-draft-btn')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        await saveChanges();
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });

    container.querySelector('#save-obs-btn')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        await saveChanges();
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });

    container.querySelector('#submit-lesson-btn')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const ok = await confirmDialog({
        title: 'Enviar a revisión',
        message: 'La líder recibirá esta lección en su panel “Por revisar”. Quedará en modo lectura mientras se revisa. ¿Continuar?',
        confirmText: 'Enviar a revisión',
        confirmClass: 'btn-primary',
      });
      if (!ok) return;

      btn.disabled = true;
      try {
        await saveChanges({ silent: true });
        const res = await api.post(`/api/lessons/${lesson.id}/submit`, {});
        lesson = res.lesson;
        dirty = false;
        if (typeof updateBadge === 'function') updateBadge(res.pendingReviewCount || 0);
        showToast('Lección enviada a revisión.', 'success');
        render();
      } catch (err) {
        showToast(err.message, 'error', 4500);
      } finally {
        btn.disabled = false;
      }
    });

    container.querySelector('#observe-btn')?.addEventListener('click', async (e) => {
      const obsVal = container.querySelector('#obs-input')?.value || '';
      if (!obsVal.trim()) {
        showToast('Escribe primero tus observaciones antes de devolver la lección.', 'warning', 4200);
        container.querySelector('#obs-input')?.focus();
        return;
      }
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        await saveChanges({ silent: true });
        const res = await api.post(`/api/lessons/${lesson.id}/review`, {
          action: 'observe',
          observaciones_lider: obsVal,
        });
        lesson = res.lesson;
        dirty = false;
        if (typeof updateBadge === 'function') updateBadge(res.pendingReviewCount || 0);
        showToast('Lección devuelta con observaciones.', 'warning');
        render();
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });

    container.querySelector('#approve-btn')?.addEventListener('click', async (e) => {
      const ok = await confirmDialog({
        title: 'Aprobar lección',
        message: 'La lección quedará aprobada y en modo lectura para el maestro. Podrás reabrirla cuando quieras.',
        confirmText: 'Sí, aprobar',
        confirmClass: 'btn-success',
      });
      if (!ok) return;

      const obsVal = container.querySelector('#obs-input')?.value || '';
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        await saveChanges({ silent: true });
        const res = await api.post(`/api/lessons/${lesson.id}/review`, {
          action: 'approve',
          observaciones_lider: obsVal,
        });
        lesson = res.lesson;
        dirty = false;
        if (typeof updateBadge === 'function') updateBadge(res.pendingReviewCount || 0);
        showToast('¡Lección aprobada!', 'success');
        render();
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });

    container.querySelector('#reopen-btn')?.addEventListener('click', async (e) => {
      const ok = await confirmDialog({
        title: 'Reabrir lección',
        message: 'La lección volverá a “Con observaciones” para que el maestro pueda corregirla.',
        confirmText: 'Reabrir',
        confirmClass: 'btn-danger',
      });
      if (!ok) return;

      const obsVal = container.querySelector('#obs-input')?.value || '';
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        const res = await api.post(`/api/lessons/${lesson.id}/review`, {
          action: 'reopen',
          observaciones_lider: obsVal,
          target: 'con_observaciones',
        });
        lesson = res.lesson;
        dirty = false;
        if (typeof updateBadge === 'function') updateBadge(res.pendingReviewCount || 0);
        showToast('Lección reabierta.', 'info');
        render();
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });

    container.querySelector('#camera-input')?.addEventListener('change', (e) => {
      handleFiles(e.target.files);
      e.target.value = '';
    });
    container.querySelector('#gallery-input')?.addEventListener('change', (e) => {
      handleFiles(e.target.files);
      e.target.value = '';
    });

    container.querySelectorAll('[data-delete-photo]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const photoId = Number(btn.dataset.deletePhoto);
        const photo = lesson.photos.find((p) => p.id === photoId);
        if (photo) deletePhoto(photo);
      });
    });

    container.querySelectorAll('[data-photo-idx]').forEach((thumb) => {
      thumb.addEventListener('click', () => {
        const idx = Number(thumb.dataset.photoIdx);
        openLightbox(lesson.photos, idx, {
          canDelete: canEditContent(),
          onDelete: (photo) => deletePhoto(photo),
        });
      });
    });
  }

  render();
}
