import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function clamp(v, min = 0, max = 255) {
  return Math.max(min, Math.min(max, Math.round(v)));
}

function insideRoundedRect(x, y, cx, cy, half, radius) {
  const dx = Math.max(Math.abs(x - cx) - (half - radius), 0);
  const dy = Math.max(Math.abs(y - cy) - (half - radius), 0);
  return dx * dx + dy * dy <= radius * radius;
}

function signedDistRoundedRect(x, y, cx, cy, half, radius) {
  const dx = Math.abs(x - cx) - (half - radius);
  const dy = Math.abs(y - cy) - (half - radius);
  const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
  const inside = Math.min(Math.max(dx, dy), 0);
  return outside + inside - radius;
}

function pointInTriangle(px, py, ax, ay, bx, by, cx, cy) {
  const s1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
  const s2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
  const s3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  const hasNeg = s1 < 0 || s2 < 0 || s3 < 0;
  const hasPos = s1 > 0 || s2 > 0 || s3 > 0;
  return !(hasNeg && hasPos);
}

function renderIconPng(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const cx = size / 2;
  const cy = size / 2;
  const pad = size * 0.04;
  const half = size / 2 - pad;
  const radius = size * 0.22;

  // Film frame inner border
  const frameHalfW = size * 0.31;
  const frameHalfH = size * 0.24;

  // Crisp play triangle centered slightly right
  const triA = [cx - size * 0.085, cy - size * 0.135];
  const triB = [cx - size * 0.085, cy + size * 0.135];
  const triC = [cx + size * 0.155, cy];

  for (let y = 0; y < size; y++) {
    const rowOffset = y * (size * 4 + 1);
    raw[rowOffset] = 0; // filter none
    for (let x = 0; x < size; x++) {
      const px = rowOffset + 1 + x * 4;
      const dRect = signedDistRoundedRect(x, y, cx, cy, half, radius);
      if (dRect > 1) {
        raw[px] = 0;
        raw[px + 1] = 0;
        raw[px + 2] = 0;
        raw[px + 3] = 0;
        continue;
      }

      const alphaEdge = dRect > -1 ? clamp(((1 - dRect) / 2) * 255) : 255;

      // Obsidian base gradient with soft 4-model aura (sky, emerald, amber, rose)
      const nx = x / size;
      const ny = y / size;
      let r = 11 + ny * 6;
      let g = 14 + ny * 8;
      let b = 22 + ny * 12;

      const glowSky = Math.exp(-((nx - 0.25) ** 2 + (ny - 0.25) ** 2) / 0.16);
      const glowEmerald = Math.exp(-((nx - 0.78) ** 2 + (ny - 0.28) ** 2) / 0.18);
      const glowAmber = Math.exp(-((nx - 0.28) ** 2 + (ny - 0.78) ** 2) / 0.2);
      const glowRose = Math.exp(-((nx - 0.76) ** 2 + (ny - 0.78) ** 2) / 0.18);

      r += glowSky * 18 + glowEmerald * 14 + glowAmber * 58 + glowRose * 56;
      g += glowSky * 58 + glowEmerald * 68 + glowAmber * 40 + glowRose * 22;
      b += glowSky * 84 + glowEmerald * 50 + glowAmber * 8 + glowRose * 42;

      // Subtle rounded border sheen
      if (dRect > -size * 0.014 && dRect <= 0) {
        r += 42;
        g += 52;
        b += 68;
      }

      // Film sprocket frame outline
      const dxF = Math.abs(x - cx);
      const dyF = Math.abs(y - cy);
      const inOuterF =
        dxF <= frameHalfW &&
        dyF <= frameHalfH &&
        insideRoundedRect(x, y, cx, cy, frameHalfW, size * 0.045);
      const onFrameBorder =
        inOuterF &&
        (dxF >= frameHalfW - size * 0.022 || dyF >= frameHalfH - size * 0.022);
      if (onFrameBorder) {
        r = r * 0.25 + 235 * 0.75;
        g = g * 0.25 + 242 * 0.75;
        b = b * 0.25 + 252 * 0.75;
      }

      // Crisp 4-color accent dots above frame
      const dotY = cy - frameHalfH - size * 0.065;
      const dotColors = [
        [56, 189, 248], // Seedance sky
        [52, 211, 153], // HappyWan emerald
        [245, 158, 11], // Kling amber
        [251, 113, 133], // PixVerse rose
      ];
      for (let i = 0; i < 4; i++) {
        const dotX = cx + (i - 1.5) * size * 0.065;
        if (Math.hypot(x - dotX, y - dotY) <= size * 0.019) {
          [r, g, b] = dotColors[i];
        }
      }

      // Play aperture triangle with subtle gradient
      if (pointInTriangle(x, y, triA[0], triA[1], triB[0], triB[1], triC[0], triC[1])) {
        const t = (x - triA[0]) / (triC[0] - triA[0]);
        r = 56 * (1 - t) + 250 * t;
        g = 189 * (1 - t) + 250 * t;
        b = 248 * (1 - t) + 255 * t;
      }

      raw[px] = clamp(r);
      raw[px + 1] = clamp(g);
      raw[px + 2] = clamp(b);
      raw[px + 3] = alphaEdge;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw, { level: 9 });
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const outDir = path.join(process.cwd(), 'build');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'icon.png'), renderIconPng(512));

// Android mipmap targets if android project exists
const mipmapSizes = [
  ['mipmap-mdpi', 48],
  ['mipmap-hdpi', 72],
  ['mipmap-xhdpi', 96],
  ['mipmap-xxhdpi', 144],
  ['mipmap-xxxhdpi', 192],
];

const resDir = path.join(process.cwd(), 'android', 'app', 'src', 'main', 'res');
if (fs.existsSync(resDir)) {
  for (const [folder, sz] of mipmapSizes) {
    const dir = path.join(resDir, folder);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const png = renderIconPng(sz);
    fs.writeFileSync(path.join(dir, 'ic_launcher.png'), png);
    fs.writeFileSync(path.join(dir, 'ic_launcher_round.png'), png);
    fs.writeFileSync(path.join(dir, 'ic_launcher_foreground.png'), png);
  }
}

console.log('Generated build/icon.png (512x512)' + (fs.existsSync(resDir) ? ' and Android mipmap launcher icons.' : '.'));
