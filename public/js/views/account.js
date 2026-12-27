import { api } from '../api.js';
import { isStandalonePwa } from '../components/installModal.js';
import { esc, formatBytes, formatDateTime, icons, showToast } from '../utils.js';

export async function renderAccount(container, { user, onLogout, onInstallClick }) {
  const isLeader = user.role === 'lider';
  let backups = [];

  if (isLeader) {
    try {
      const res = await api.get('/api/backups');
      backups = res.backups || [];
    } catch {
      backups = [];
    }
  }

  function render() {
    container.innerHTML = `
      <div class="card">
        <div style="display:flex;align-items:center;gap:14px;">
          <div style="width:52px;height:52px;border-radius:16px;background:var(--brand-soft);color:var(--brand);display:flex;align-items:center;justify-content:center;font-size:21px;font-weight:800;flex-shrink:0;">
            ${esc((user.full_name || user.username).slice(0, 1).toUpperCase())}
          </div>
          <div style="min-width:0;flex:1;">
            <div style="font-size:18px;font-weight:800;">${esc(user.full_name)}</div>
            <div style="font-size:13.5px;color:var(--ink-secondary);">
              Usuario: <strong>${esc(user.username)}</strong> ·
              ${isLeader ? 'Líder (administradora)' : 'Maestro'}
            </div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="section-header" style="margin-top:0;">
          <h3 class="section-title">App instalable</h3>
        </div>
        <p style="margin:0 0 12px;font-size:14px;color:var(--ink-secondary);">
          ${isStandalonePwa()
            ? 'Lecciones Vk ya está instalada en tu dispositivo.'
            : 'Instala Lecciones Vk en la pantalla de inicio de tu iPhone o Android para abrirla como app.'}
        </p>
        <button type="button" id="acc-install-btn" class="btn btn-secondary">
          ${icons.phone} ${isStandalonePwa() ? 'Ver estado' : 'Instalar en mi celular'}
        </button>
      </div>

      <div class="card">
        <div class="section-header" style="margin-top:0;">
          <h3 class="section-title">Cambiar contraseña</h3>
        </div>
        <form id="pw-form">
          <div id="pw-err" class="form-error" style="display:none;"></div>
          <div class="field">
            <label for="pw-current">Contraseña actual</label>
            <input id="pw-current" class="input" type="password" autocomplete="current-password" required>
          </div>
          <div class="field">
            <label for="pw-new">Nueva contraseña</label>
            <input id="pw-new" class="input" type="password" autocomplete="new-password" minlength="6" placeholder="Mínimo 6 caracteres" required>
          </div>
          <button type="submit" id="pw-submit" class="btn btn-primary">Actualizar contraseña</button>
        </form>
      </div>

      ${isLeader ? `
        <div class="card">
          <div class="section-header" style="margin-top:0;">
            <h3 class="section-title">${icons.database} Respaldos de la base de datos</h3>
            <button type="button" id="create-backup-btn" class="btn btn-secondary btn-sm">
              Crear respaldo
            </button>
          </div>
          <p style="margin:0 0 10px;font-size:13.5px;color:var(--ink-secondary);">
            Se generan respaldos automáticos cada 6 horas y se conservan los últimos 30.
          </p>
          <div id="backup-list">
            ${backups.length === 0
              ? `<div style="font-size:13.5px;color:var(--ink-muted);">Aún no hay respaldos guardados.</div>`
              : backups.slice(0, 8).map((b) => `
                <div class="backup-row">
                  <div style="min-width:0;">
                    <div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(b.filename)}</div>
                    <div style="font-size:12px;color:var(--ink-muted);">${esc(formatDateTime(b.created_at))} · ${formatBytes(b.size_bytes)}</div>
                  </div>
                  <a class="btn btn-ghost btn-sm" href="/api/backups/${encodeURIComponent(b.filename)}" download>
                    ${icons.download} Bajar
                  </a>
                </div>
              `).join('')}
          </div>
        </div>
      ` : ''}

      <div class="card">
        <button type="button" id="logout-btn" class="btn btn-danger-outline btn-block">
          ${icons.logout} Cerrar sesión
        </button>
      </div>
    `;

    container.querySelector('#acc-install-btn')?.addEventListener('click', onInstallClick);

    container.querySelector('#pw-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = container.querySelector('#pw-err');
      const btn = container.querySelector('#pw-submit');
      errBox.style.display = 'none';
      btn.disabled = true;
      try {
        await api.post('/api/auth/password', {
          currentPassword: container.querySelector('#pw-current').value,
          newPassword: container.querySelector('#pw-new').value,
        });
        container.querySelector('#pw-form').reset();
        showToast('Contraseña actualizada correctamente.', 'success');
      } catch (err) {
        errBox.textContent = err.message;
        errBox.style.display = 'block';
      } finally {
        btn.disabled = false;
      }
    });

    container.querySelector('#create-backup-btn')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Creando…';
      try {
        const res = await api.post('/api/backups', {});
        backups = res.backups || [];
        showToast('Respaldo creado correctamente.', 'success');
        render();
      } catch (err) {
        showToast(err.message, 'error');
        btn.disabled = false;
        btn.textContent = 'Crear respaldo';
      }
    });

    container.querySelector('#logout-btn')?.addEventListener('click', async () => {
      try {
        await api.post('/api/auth/logout', {});
      } catch {
        // ignore network error
      }
      onLogout();
    });
  }

  render();
}
