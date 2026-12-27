import { api } from '../api.js';
import { isStandalonePwa } from '../components/installModal.js';
import { icons } from '../utils.js';

export function renderLogin(root, { showDemoHint, onLogin, onInstallClick }) {
  const showInstall = !isStandalonePwa();
  let mode = 'login'; // 'login' | 'register'

  function render() {
    root.innerHTML = `
      <div class="login-page">
        <div class="login-card">
          <div class="login-brand">
            <img src="/icons/logo-ipuc.png" alt="Iglesia Pentecostal Unida de Colombia">
            <h1>Lecciones Vk</h1>
            <p>Escuela Dominical · IPUC · Año 2027</p>
          </div>

          <div class="auth-tabs" role="tablist">
            <button type="button" class="auth-tab ${mode === 'login' ? 'active' : ''}" data-mode="login">Iniciar sesión</button>
            <button type="button" class="auth-tab ${mode === 'register' ? 'active' : ''}" data-mode="register">Crear cuenta</button>
          </div>

          <div id="auth-error" class="form-error" style="display:none;"></div>

          ${mode === 'login' ? `
            <form id="login-form" novalidate>
              <div class="field">
                <label for="login-username">Usuario o correo</label>
                <input
                  id="login-username"
                  name="username"
                  class="input"
                  type="text"
                  autocomplete="username"
                  autocapitalize="none"
                  autocorrect="off"
                  placeholder="Ej. yeseaycardi o correo@gmail.com"
                  required
                >
              </div>

              <div class="field">
                <label for="login-password">Contraseña</label>
                <input
                  id="login-password"
                  name="password"
                  class="input"
                  type="password"
                  autocomplete="current-password"
                  placeholder="Ingresa tu contraseña"
                  required
                >
              </div>

              <button type="submit" id="login-submit" class="btn btn-primary btn-block" style="margin-top:6px;">
                Iniciar sesión
              </button>
            </form>
          ` : `
            <form id="register-form" novalidate>
              <div class="field">
                <label for="reg-name">Nombre completo</label>
                <input id="reg-name" class="input" type="text" autocomplete="name" placeholder="Ej. María López" required>
              </div>
              <div class="field">
                <label for="reg-email">Correo electrónico (opcional)</label>
                <input id="reg-email" class="input" type="email" autocomplete="email" autocapitalize="none" placeholder="Ej. maria@gmail.com">
              </div>
              <div class="field">
                <label for="reg-user">Usuario (sin espacios)</label>
                <input id="reg-user" class="input" type="text" autocomplete="username" autocapitalize="none" autocorrect="off" placeholder="Ej. maria.lopez" required>
              </div>
              <div class="field">
                <label for="reg-pass">Contraseña</label>
                <input id="reg-pass" class="input" type="password" autocomplete="new-password" minlength="6" placeholder="Mínimo 6 caracteres" required>
              </div>
              <div class="field">
                <label for="reg-pass-confirm">Confirmar contraseña</label>
                <input id="reg-pass-confirm" class="input" type="password" autocomplete="new-password" minlength="6" placeholder="Repite tu contraseña" required>
              </div>
              <button type="submit" id="reg-submit" class="btn btn-primary btn-block" style="margin-top:6px;">
                Crear cuenta de maestro
              </button>
            </form>
          `}

          <p class="session-note">Tu sesión quedará iniciada en este dispositivo hasta que salgas.</p>

          ${showInstall ? `
            <div class="login-install-bar">
              <button type="button" id="login-install-btn" class="btn btn-ghost btn-sm">
                ${icons.phone} Instalar como app en tu celular
              </button>
            </div>
          ` : ''}

          ${showDemoHint && mode === 'login' ? `
            <details class="demo-box">
              <summary>Cuentas de prueba locales (toca para rellenar)</summary>
              <div class="demo-list">
                <button type="button" class="demo-chip" data-user="yeseaycardi" data-pass="yeseaycardi">
                  <div>
                    <strong>Líder (Yese Aycardi)</strong>
                    <span>Usuario: yeseaycardi · Clave: yeseaycardi</span>
                  </div>
                  ${icons.chevronRight}
                </button>
                <button type="button" class="demo-chip" data-user="ana" data-pass="Maestro2027!">
                  <div>
                    <strong>Ana Martínez (maestra)</strong>
                    <span>Usuario: ana · Clave: Maestro2027!</span>
                  </div>
                  ${icons.chevronRight}
                </button>
                <button type="button" class="demo-chip" data-user="carlos" data-pass="Maestro2027!">
                  <div>
                    <strong>Carlos Gómez (maestro)</strong>
                    <span>Usuario: carlos · Clave: Maestro2027!</span>
                  </div>
                  ${icons.chevronRight}
                </button>
              </div>
            </details>
          ` : ''}
        </div>
      </div>
    `;

    bindEvents();
  }

  function showErr(msg) {
    const errBox = root.querySelector('#auth-error');
    if (!errBox) return;
    errBox.textContent = msg;
    errBox.style.display = 'block';
  }

  function bindEvents() {
    root.querySelectorAll('[data-mode]').forEach((tab) => {
      tab.addEventListener('click', () => {
        mode = tab.dataset.mode;
        render();
      });
    });

    root.querySelector('#login-install-btn')?.addEventListener('click', onInstallClick);

    root.querySelectorAll('.demo-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const u = root.querySelector('#login-username');
        const p = root.querySelector('#login-password');
        if (u && p) {
          u.value = chip.dataset.user;
          p.value = chip.dataset.pass;
          root.querySelector('#auth-error').style.display = 'none';
          p.focus();
        }
      });
    });

    root.querySelector('#login-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      root.querySelector('#auth-error').style.display = 'none';
      const username = root.querySelector('#login-username').value.trim();
      const password = root.querySelector('#login-password').value;
      const btn = root.querySelector('#login-submit');

      if (!username || !password) return showErr('Ingresa tu usuario (o correo) y contraseña.');

      btn.disabled = true;
      btn.textContent = 'Ingresando…';
      try {
        const data = await api.post('/api/auth/login', { username, password });
        onLogin(data);
      } catch (err) {
        showErr(err.message || 'No se pudo iniciar sesión.');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Iniciar sesión';
      }
    });

    root.querySelector('#register-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      root.querySelector('#auth-error').style.display = 'none';
      const full_name = root.querySelector('#reg-name').value.trim();
      const email = root.querySelector('#reg-email').value.trim().toLowerCase();
      const username = root.querySelector('#reg-user').value.trim().toLowerCase();
      const password = root.querySelector('#reg-pass').value;
      const confirm_password = root.querySelector('#reg-pass-confirm').value;
      const btn = root.querySelector('#reg-submit');

      if (full_name.length < 2) return showErr('Escribe tu nombre completo.');
      if (!username && !email) return showErr('Escribe un nombre de usuario o un correo.');
      if (password.length < 6) return showErr('La contraseña debe tener al menos 6 caracteres.');
      if (password !== confirm_password) return showErr('Las contraseñas no coinciden.');

      btn.disabled = true;
      btn.textContent = 'Creando cuenta…';
      try {
        const data = await api.post('/api/auth/register', {
          full_name,
          email,
          username,
          password,
          confirm_password,
        });
        onLogin(data);
      } catch (err) {
        showErr(err.message || 'No se pudo crear la cuenta.');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Crear cuenta de maestro';
      }
    });
  }

  render();
}
