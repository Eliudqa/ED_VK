import { api } from '../api.js';
import { isStandalonePwa } from '../components/installModal.js';
import { esc, icons, showToast } from '../utils.js';

function roleLabel(role) {
  if (role === 'lider') return 'Líder de lecciones';
  if (role === 'lider_ed') return 'Líder ED';
  return 'Maestro';
}

export async function renderAccount(container, { user, onLogout, onInstallClick }) {
  const isAnyLeader = user.role === 'lider' || user.role === 'lider_ed';
  const churchFull = user.church_full_name || 'IPUC Villa Katanga';
  let church = null;

  if (isAnyLeader) {
    try {
      const res = await api.get('/api/church');
      church = res.church || null;
    } catch {
      church = null;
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
              Usuario: <strong>${esc(user.username)}</strong> · ${esc(roleLabel(user.role))}
            </div>
            <div style="font-size:12.5px;color:var(--brand);font-weight:700;margin-top:2px;">
              ${esc(churchFull)}
            </div>
          </div>
        </div>
      </div>

      ${isAnyLeader && church ? `
        <div class="card">
          <div class="section-header" style="margin-top:0;">
            <h3 class="section-title">Código de congregación</h3>
            <span class="cat-fraction">${esc(church.name)}</span>
          </div>
          <p style="margin:0 0 12px;font-size:13.5px;color:var(--ink-secondary);">
            Código permanente de <strong>${esc(church.full_name)}</strong>. Compártelo únicamente con los maestros de tu congregación para que puedan crear su cuenta.
          </p>
          <div class="church-code-box">
            <span id="church-code-value" class="church-code-display">${esc(church.code)}</span>
            <button type="button" id="copy-church-code-btn" class="btn btn-primary btn-sm">
              Copiar
            </button>
          </div>
        </div>
      ` : ''}

      <div class="card">
        <div class="section-header" style="margin-top:0;">
          <h3 class="section-title">App instalable</h3>
        </div>
        <p style="margin:0 0 12px;font-size:14px;color:var(--ink-secondary);">
          ${isStandalonePwa()
            ? 'Lecciones 2027 ya está instalada en tu dispositivo.'
            : 'Instala Lecciones 2027 en la pantalla de inicio de tu iPhone o Android para abrirla como app.'}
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

      <div class="card">
        <div class="section-header" style="margin-top:0;">
          <h3 class="section-title">Información y soporte</h3>
        </div>
        <p style="margin:0 0 10px;font-size:13.5px;color:var(--ink-secondary);line-height:1.55;">
          App desarrollada por <strong>Eliud Samuel Quiroz</strong>. Si tienes dudas, quejas o sugerencias, puedes contactarlo directamente:
        </p>
        <div class="support-links" style="margin-top:8px;">
          <a class="btn btn-secondary btn-sm" href="mailto:eliudsamuel123@gmail.com?subject=Soporte%20Lecciones%202027">
            eliudsamuel123@gmail.com
          </a>
          <a class="btn btn-secondary btn-sm" href="https://wa.me/573024535524?text=Hola%20Eliud%2C%20te%20escribo%20sobre%20la%20app%20Lecciones%202027" target="_blank" rel="noopener noreferrer">
            WhatsApp / Tel: 3024535524
          </a>
        </div>
      </div>

      <div class="card">
        <button type="button" id="logout-btn" class="btn btn-danger-outline btn-block">
          ${icons.logout} Cerrar sesión
        </button>
      </div>
    `;

    container.querySelector('#copy-church-code-btn')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(church.code);
        showToast(`Código ${church.code} copiado.`, 'success');
      } catch {
        showToast(`Código: ${church.code}`, 'info', 4500);
      }
    });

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
