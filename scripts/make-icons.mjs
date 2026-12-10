// Generates public/icons/icon{16,32,48,128}.png with zero dependencies (supersampled raster + zlib).
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
const crc32 = (buf) => {
  let c = -1;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

export function png(size, pixel, height = size) {
  const raw = Buffer.alloc((size * 4 + 1) * height);
  const S = 4; // supersampling
  for (let y = 0; y < height; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < S; sy++)
        for (let sx = 0; sx < S; sx++) {
          const [pr, pg, pb, pa] = pixel((x + (sx + 0.5) / S) / size, (y + (sy + 0.5) / S) / height);
          r += pr * pa; g += pg * pa; b += pb * pa; a += pa;
        }
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = a ? r / a : 0; raw[o + 1] = a ? g / a : 0; raw[o + 2] = a ? b / a : 0; raw[o + 3] = (a / (S * S)) * 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// rounded square with indigo→pink gradient, white "play" triangle + small stacked bars (multi-platform)
function pixel(u, v) {
  const rad = 0.22, m = 0.02;
  const qx = Math.max(Math.abs(u - 0.5) - (0.5 - m - rad), 0);
  const qy = Math.max(Math.abs(v - 0.5) - (0.5 - m - rad), 0);
  if (Math.hypot(qx, qy) > rad) return [0, 0, 0, 0];
  const t = (u + v) / 2;
  let col = [79 + (236 - 79) * t, 70 + (72 - 70) * t, 229 + (153 - 229) * t];
  // play triangle
  const inTri = u > 0.33 && u < 0.72 && Math.abs(v - 0.5) < (0.72 - u) * 0.62;
  if (inTri) col = [255, 255, 255];
  return [...col, 1];
}

if (import.meta.url === `file://${process.argv[1]}`) {
  mkdirSync('public/icons', { recursive: true });
  for (const s of [16, 32, 48, 128]) writeFileSync(`public/icons/icon${s}.png`, png(s, pixel));
  console.log('icons written');
}
