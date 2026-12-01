/* Draws the app icon (build/icon.png, 1024x1024) with no dependencies. electron-builder turns it into
   .icns (macOS) and .ico (Windows). Run: npm run icon */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const N = 1024, SS = 4; // size, supersampling per axis
const px = new Float32Array(N * N * 4); // premultiplied RGBA, 0..1

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
// Coverage of a rounded rectangle at (x, y).
const inRound = (x, y, x0, y0, x1, y1, r) => {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.max(x0 + r, Math.min(x1 - r, x)), cy = Math.max(y0 + r, Math.min(y1 - r, y));
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};

function fill(test, color, alpha = 1) {
  const [r, g, b] = typeof color === 'function' ? [0, 0, 0] : color;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let hit = 0;
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) if (test(x + (sx + 0.5) / SS, y + (sy + 0.5) / SS)) hit++;
    if (!hit) continue;
    const a = (hit / (SS * SS)) * alpha;
    const c = typeof color === 'function' ? color(x, y) : [r, g, b];
    const i = (y * N + x) * 4;
    for (let k = 0; k < 3; k++) px[i + k] = c[k] * a + px[i + k] * (1 - a);
    px[i + 3] = a + px[i + 3] * (1 - a);
  }
}

// Background: macOS-style rounded square (824px body on a 1024 canvas), blue gradient.
const top = hex('#3b82f6'), bot = hex('#1d4ed8');
fill((x, y) => inRound(x, y, 100, 100, 924, 924, 185), (x, y) => {
  const t = (y - 100) / 824; return top.map((v, k) => v + (bot[k] - v) * t);
});
// Sheet with a header band and grid lines.
const S0 = 230, S1 = 794, R = 36;
fill((x, y) => inRound(x, y, S0, S0, S1, S1, R), hex('#ffffff'));
fill((x, y) => inRound(x, y, S0, S0, S1, S1, R) && y < S0 + 120, hex('#dbe7fd'));
const line = hex('#93b4f0');
for (const y of [S0 + 120, S0 + 230, S0 + 340, S0 + 450]) fill((x, yy) => x > S0 && x < S1 && Math.abs(yy - y) <= 5, line);
for (const x of [S0 + 188, S0 + 376]) fill((xx, y) => y > S0 && y < S1 && Math.abs(xx - x) <= 5, line);

// Encode PNG (RGBA, 8-bit, no filter).
const raw = Buffer.alloc(N * (N * 4 + 1));
for (let y = 0; y < N; y++) {
  raw[y * (N * 4 + 1)] = 0;
  for (let x = 0; x < N; x++) {
    const i = (y * N + x) * 4, o = y * (N * 4 + 1) + 1 + x * 4, a = px[i + 3];
    for (let k = 0; k < 3; k++) raw[o + k] = a ? Math.round((px[i + k] / a) * 255) : 0;
    raw[o + 3] = Math.round(a * 255);
  }
}
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 6;
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
]);
const out = path.join(__dirname, '..', 'build', 'icon.png');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, png);
console.log('Wrote ' + out);
