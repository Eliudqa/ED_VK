import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(__dirname, '..', 'public', 'icons');
fs.mkdirSync(outDir, { recursive: true });

// Minimal pure-JS PNG encoder
function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter none
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

// Signed-distance / analytical antialiased drawing in normalized [0, 1] coords
function clamp(v, a = 0, b = 1) { return Math.max(a, Math.min(b, v)); }
function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function sdRoundedBox(px, py, cx, cy, hw, hh, r) {
  const dx = Math.abs(px - cx) - hw + r;
  const dy = Math.abs(py - cy) - hh + r;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax, pay = py - ay;
  const bax = bx - ax, bay = by - ay;
  const h = clamp((pax * bax + pay * bay) / (bax * bax + bay * bay));
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function blend(dst, idx, r, g, b, a) {
  const ia = a * (1 - 0) ;
  const da = dst[idx + 3] / 255;
  const outA = ia + da * (1 - ia);
  if (outA <= 0) return;
  dst[idx] = Math.round((r * ia + dst[idx] * da * (1 - ia)) / outA);
  dst[idx + 1] = Math.round((g * ia + dst[idx + 1] * da * (1 - ia)) / outA);
  dst[idx + 2] = Math.round((b * ia + dst[idx + 2] * da * (1 - ia)) / outA);
  dst[idx + 3] = Math.round(outA * 255);
}

function renderIcon(size, maskable = false) {
  const rgba = Buffer.alloc(size * size * 4);
  const aa = 1.4 / size;
  const scale = maskable ? 0.78 : 0.96;

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const idx = (py * size + px) * 4;
      const nx = (px + 0.5) / size;
      const ny = (py + 0.5) / size;

      // Subtle warm-teal gradient background
      const grad = clamp(0.15 * nx + 0.85 * ny);
      const bgR = 26 + (21 - 26) * grad;
      const bgG = 104 + (74 - 104) * grad;
      const bgB = 98 + (72 - 98) * grad;

      // Radial glow behind emblem
      const distGlow = Math.hypot(nx - 0.5, ny - 0.42);
      const glow = Math.pow(clamp(1 - distGlow * 1.45), 2) * 0.24;
      const fR = clamp(bgR + 217 * glow * 0.35, 0, 255);
      const fG = clamp(bgG + 190 * glow * 0.45, 0, 255);
      const fB = clamp(bgB + 120 * glow * 0.25, 0, 255);

      if (maskable) {
        rgba[idx] = Math.round(fR);
        rgba[idx + 1] = Math.round(fG);
        rgba[idx + 2] = Math.round(fB);
        rgba[idx + 3] = 255;
      } else {
        const bgDist = sdRoundedBox(nx, ny, 0.5, 0.5, 0.5, 0.5, 0.22);
        const bgAlpha = 1 - smoothstep(-aa, aa, bgDist);
        rgba[idx] = Math.round(fR);
        rgba[idx + 1] = Math.round(fG);
        rgba[idx + 2] = Math.round(fB);
        rgba[idx + 3] = Math.round(bgAlpha * 255);
      }

      // Map coords into icon space centered at (0.5, 0.5)
      const x = (nx - 0.5) / scale + 0.5;
      const y = (ny - 0.5) / scale + 0.5;

      // Subtle inner gold border ring for polish
      if (!maskable) {
        const ringDist = Math.abs(sdRoundedBox(nx, ny, 0.5, 0.5, 0.46, 0.46, 0.185)) - 0.005;
        const ringA = (1 - smoothstep(-aa, aa, ringDist)) * 0.20;
        if (ringA > 0) blend(rgba, idx, 245, 214, 138, ringA);
      }

      // Golden rising sun circle above the open Bible
      const sunCx = 0.5, sunCy = 0.355;
      const sunDist = Math.hypot(x - sunCx, y - sunCy) - 0.085;
      const sunA = 1 - smoothstep(-aa, aa, sunDist);
      if (sunA > 0 && y < 0.44) {
        blend(rgba, idx, 244, 185, 66, sunA);
      }

      // Sun rays
      const rayAngles = [-Math.PI / 2, -Math.PI * 0.72, -Math.PI * 0.28, -Math.PI * 0.88, -Math.PI * 0.12];
      for (const ang of rayAngles) {
        const r1 = 0.115, r2 = 0.165;
        const dRay = sdSegment(
          x, y,
          sunCx + Math.cos(ang) * r1, sunCy + Math.sin(ang) * r1,
          sunCx + Math.cos(ang) * r2, sunCy + Math.sin(ang) * r2
        ) - 0.015;
        const rayA = 1 - smoothstep(-aa, aa, dRay);
        if (rayA > 0) blend(rgba, idx, 251, 207, 102, rayA);
      }

      // Open book base shadow/cover (warm dark gold / amber rim)
      const leftCover = sdRoundedBox(x, y + (x - 0.34) * 0.10, 0.345, 0.59, 0.165, 0.145, 0.025);
      const rightCover = sdRoundedBox(x, y - (x - 0.66) * 0.10, 0.655, 0.59, 0.165, 0.145, 0.025);
      const coverA = 1 - smoothstep(-aa, aa, Math.min(leftCover, rightCover));
      if (coverA > 0) blend(rgba, idx, 232, 174, 62, coverA);

      // Left crisp cream page
      const lpx = x, lpy = y + (x - 0.35) * 0.13;
      const leftPage = sdRoundedBox(lpx, lpy, 0.355, 0.56, 0.142, 0.132, 0.022);
      const leftA = 1 - smoothstep(-aa, aa, leftPage);
      if (leftA > 0) blend(rgba, idx, 253, 250, 243, leftA);

      // Right crisp cream page
      const rpx = x, rpy = y - (x - 0.65) * 0.13;
      const rightPage = sdRoundedBox(rpx, rpy, 0.645, 0.56, 0.142, 0.132, 0.022);
      const rightA = 1 - smoothstep(-aa, aa, rightPage);
      if (rightA > 0) blend(rgba, idx, 247, 242, 232, rightA);

      // Subtle text lines on left page
      for (let i = 0; i < 3; i++) {
        const ly = 0.505 + i * 0.052;
        const dLine = sdSegment(lpx, lpy, 0.255, ly, 0.445, ly) - 0.011;
        const lineA = (1 - smoothstep(-aa, aa, dLine)) * 0.45 * leftA;
        if (lineA > 0) blend(rgba, idx, 31, 94, 91, lineA);
      }

      // Subtle text lines on right page
      for (let i = 0; i < 3; i++) {
        const ry = 0.505 + i * 0.052;
        const dLine = sdSegment(rpx, rpy, 0.555, ry, 0.745, ry) - 0.011;
        const lineA = (1 - smoothstep(-aa, aa, dLine)) * 0.38 * rightA;
        if (lineA > 0) blend(rgba, idx, 31, 94, 91, lineA);
      }

      // Center spine crease
      const spineD = sdSegment(x, y, 0.5, 0.425, 0.5, 0.725) - 0.012;
      const spineA = 1 - smoothstep(-aa, aa, spineD);
      if (spineA > 0) blend(rgba, idx, 31, 94, 91, spineA * 0.65);

      // Bookmark ribbon
      const ribD = sdRoundedBox(x, y, 0.68, 0.71, 0.022, 0.068, 0.008);
      const ribA = 1 - smoothstep(-aa, aa, ribD);
      if (ribA > 0) blend(rgba, idx, 209, 77, 92, ribA);
    }
  }

  return encodePNG(size, size, rgba);
}

const files = [
  { name: 'icon-192.png', size: 192, maskable: false },
  { name: 'icon-512.png', size: 512, maskable: false },
  { name: 'maskable-512.png', size: 512, maskable: true },
  { name: 'apple-touch-icon.png', size: 180, maskable: true },
];

for (const f of files) {
  const buf = renderIcon(f.size, f.maskable);
  fs.writeFileSync(path.join(outDir, f.name), buf);
  console.log(`Generated ${f.name} (${buf.length} bytes)`);
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0.2" y2="1">
      <stop offset="0%" stop-color="#1E6F69"/>
      <stop offset="100%" stop-color="#154A48"/>
    </linearGradient>
  </defs>
  <rect width="100" height="100" rx="22" fill="url(#bg)"/>
  <circle cx="50" cy="36" r="8.5" fill="#F4B942"/>
  <g stroke="#FBCF66" stroke-width="3.2" stroke-linecap="round">
    <line x1="50" y1="24" x2="50" y2="19"/>
    <line x1="40" y1="27" x2="36" y2="23"/>
    <line x1="60" y1="27" x2="64" y2="23"/>
    <line x1="36" y1="35" x2="31" y2="33"/>
    <line x1="64" y1="35" x2="69" y2="33"/>
  </g>
  <path d="M18 46 Q34 42 50 50 Q66 42 82 46 L82 74 Q66 70 50 78 Q34 70 18 74 Z" fill="#E8AE3E"/>
  <path d="M21 43 Q35.5 39 49 47 L49 73 Q35.5 65 21 69 Z" fill="#FDFAF3"/>
  <path d="M79 43 Q64.5 39 51 47 L51 73 Q64.5 65 79 69 Z" fill="#F7F2E8"/>
  <g stroke="#1F5E5B" stroke-opacity="0.45" stroke-width="2.2" stroke-linecap="round">
    <line x1="27" y1="51" x2="43" y2="53"/>
    <line x1="27" y1="57" x2="43" y2="59"/>
    <line x1="27" y1="63" x2="40" y2="65"/>
    <line x1="57" y1="53" x2="73" y2="51"/>
    <line x1="57" y1="59" x2="73" y2="57"/>
    <line x1="60" y1="65" x2="73" y2="63"/>
  </g>
  <rect x="65" y="64" width="5" height="14" rx="2" fill="#D14D5C"/>
</svg>`;
fs.writeFileSync(path.join(outDir, 'favicon.svg'), svg);
console.log('Generated favicon.svg');
