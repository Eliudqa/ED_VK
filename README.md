# Lecciones Vk — Escuela Dominical 2027 (Web Instalable / PWA)

Aplicación web instalable (**PWA**) diseñada especialmente para celular (iPhone y Android) y computadora. Permite a los maestros de escuela dominical subir las lecciones de los **52 domingos de 2027** en las **5 categorías** (260 lecciones en total) y a la líder revisarlas, dejar observaciones, devolverlas o aprobarlas.

## Características principales

- **5 categorías pre-cargadas**: Escogidos de Cristo, Corderitos, Luceritos, Rayos de Luz y Embajadores.
- **52 domingos de 2027** calculados automáticamente (del 3 de enero al 26 de diciembre = 260 lecciones).
- **14 campos completos por lección** con textos largos y saltos de línea.
- **Subida dual**: escribir campo por campo, o tomar/subir fotos de hojas manuscritas o impresas (**"Tomar foto"** abre la cámara, **"Elegir de la galería"** permite múltiples fotos).
- **Compresión automática en el celular** antes de subir + **visor ampliado con zoom** (pinch-to-zoom, botones +/−, arrastre y navegación entre fotos).
- **Flujo de revisión estricto aplicado en el servidor**: `Borrador` → `Enviada` → `Con observaciones` → `Aprobada` (bloqueada para el maestro).
- **Historial completo de cambios de estado** (quién y cuándo).
- **Permisos verificados en el servidor** (RBAC, cookies `HttpOnly`, protección CSRF, contraseñas con `scrypt` + salt único, validación binaria real de imágenes y entrega de fotos autenticada).
- **Respaldos automáticos** de la base de datos SQLite cada 6 horas + descarga manual desde *Mi cuenta* (solo líder).
- **Instalable como app (PWA)** en iPhone, Android y escritorio.

## Cómo ejecutar en local

Requiere **Node.js 22.5+** (no requiere `npm install`, usa únicamente módulos integrados de Node).

```bash
npm start
```

Luego abre en tu navegador: `http://localhost:3000`

### Cuentas de prueba locales (solo cuando `SEED_DEMO` no es `false`)

| Rol | Usuario | Contraseña |
| --- | --- | --- |
| Líder (administradora) | `yeseaycardi` | `yeseaycardi` |
| Maestra (ejemplo) | `ana` | `Maestro2027!` |
| Maestro (ejemplo) | `carlos` | `Maestro2027!` |

> Los maestros también pueden **crear su propia cuenta** desde la pestaña *Crear cuenta* (confirmando su contraseña). La sesión queda iniciada automáticamente por 180 días (renovación deslizante).
> Puedes cambiar tu contraseña en **Mi cuenta → Cambiar contraseña**.

## Variables de entorno (para producción en la nube)

| Variable | Descripción | Valor por defecto |
| --- | --- | --- |
| `PORT` | Puerto HTTP del servidor | `3000` |
| `DATA_DIR` | Carpeta persistente para SQLite, fotos y respaldos | `./data` |
| `NODE_ENV` | `production` desactiva las pistas de cuentas demo | `development` |
| `SHOW_DEMO_HINT` | Mostrar cuentas de prueba en el inicio de sesión | `true` fuera de producción |
| `SEED_DEMO` | Crear maestros/lecciones de ejemplo al iniciar vacío | `true` (poner `false` en producción) |
| `LEADER_USERNAME` | Usuario inicial de la líder | `yeseaycardi` |
| `LEADER_PASSWORD` | Contraseña inicial de la líder | `yeseaycardi` |
| `LEADER_NAME` | Nombre visible de la líder | `Yese Aycardi (Líder)` |

## Cómo desplegar en la nube con HTTPS

Para instalar la PWA y usar la cámara en iPhone/Android, el sitio debe servirse por **HTTPS**. El proyecto incluye:
- `render.yaml`: listo para desplegar en **Render** con disco persistente para la base de datos, fotos y respaldos.
- `Dockerfile`: listo para **Railway**, **Fly.io**, o cualquier VPS con Docker.

Recuerda definir `NODE_ENV=production`, `SEED_DEMO=false`, `SHOW_DEMO_HINT=false` y una contraseña segura en `LEADER_PASSWORD`.

## Cómo instalar en el celular

- **iPhone / iPad (Safari)**: abre la dirección web → botón **Compartir** → **“Agregar a pantalla de inicio”** → **Agregar**.
- **Android (Chrome)**: abre la dirección web → menú **⋮** → **“Instalar aplicación”** (o pulsa el botón de teléfono en la barra superior de la app).
