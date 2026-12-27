import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import JSZip from "jszip";

const ROOT = process.cwd();
const EXT_DIR = path.join(ROOT, "chrome-extension");
const ICONS_DIR = path.join(EXT_DIR, "icons");
const ZIP_NAME = "youdoyou-linkedin-clipper.zip";
const OUT_ZIP = path.join(ROOT, ".next", "private", ZIP_NAME);

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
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
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", compressed),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq > 0 ? ((px - x1) * dx + (py - y1) * dy) / lenSq : 0;
  t = Math.max(0, Math.min(1, t));
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return Math.hypot(px - cx, py - cy);
}

function renderBrandIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const radius = size * 0.24;
  const stroke = Math.max(1.2, size * 0.085);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = x + 0.5;
      const py = y + 0.5;

      // Signed distance to rounded rectangle
      const qx = Math.abs(px - size / 2) - (size / 2 - radius);
      const qy = Math.abs(py - size / 2) - (size / 2 - radius);
      const distRect =
        Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) +
        Math.min(Math.max(qx, qy), 0) -
        radius;

      const alphaMask = Math.max(0, Math.min(1, 0.5 - distRect));
      if (alphaMask <= 0) continue;

      // Diagonal gradient: #2563EB -> #4F46E5 -> #22D3EE
      const t = Math.max(0, Math.min(1, (px / size) * 0.6 + (py / size) * 0.4));
      let r, g, b;
      if (t < 0.55) {
        const k = t / 0.55;
        r = 37 + (79 - 37) * k;
        g = 99 + (70 - 99) * k;
        b = 235 + (229 - 235) * k;
      } else {
        const k = (t - 0.55) / 0.45;
        r = 79 + (34 - 79) * k;
        g = 70 + (211 - 70) * k;
        b = 229 + (238 - 229) * k;
      }

      // Crisp centered "Y" glyph + subtle spark dot
      const dLeft = distToSegment(
        px,
        py,
        size * 0.27,
        size * 0.27,
        size * 0.5,
        size * 0.53
      );
      const dRight = distToSegment(
        px,
        py,
        size * 0.73,
        size * 0.27,
        size * 0.5,
        size * 0.53
      );
      const dStem = distToSegment(
        px,
        py,
        size * 0.5,
        size * 0.52,
        size * 0.5,
        size * 0.77
      );
      const dY = Math.min(dLeft, dRight, dStem);
      const yCov = Math.max(0, Math.min(1, stroke - dY + 0.55));

      const outR = Math.round(r * (1 - yCov) + 255 * yCov);
      const outG = Math.round(g * (1 - yCov) + 255 * yCov);
      const outB = Math.round(b * (1 - yCov) + 255 * yCov);
      const outA = Math.round(alphaMask * 255);

      const idx = (y * size + x) * 4;
      rgba[idx] = outR;
      rgba[idx + 1] = outG;
      rgba[idx + 2] = outB;
      rgba[idx + 3] = outA;
    }
  }

  return encodePng(size, size, rgba);
}

function addDirToZip(zipFolder, dirPath) {
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "tests" || entry.name === "README.md") continue;
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      addDirToZip(zipFolder.folder(entry.name), fullPath);
    } else {
      zipFolder.file(entry.name, fs.readFileSync(fullPath));
    }
  }
}

async function main() {
  // Also remove a public artifact left by a previous dev/build run.
  fs.rmSync(path.join(ROOT, "public", ZIP_NAME), { force: true });
  if (!process.argv.includes("--private")) return;

  fs.mkdirSync(ICONS_DIR, { recursive: true });
  for (const size of [16, 48, 128]) {
    const png = renderBrandIcon(size);
    fs.writeFileSync(path.join(ICONS_DIR, `icon${size}.png`), png);
  }

  const zip = new JSZip();
  const rootFolder = zip.folder("youdoyou-linkedin-clipper");
  addDirToZip(rootFolder, EXT_DIR);

  const buffer = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 9 },
  });

  fs.mkdirSync(path.dirname(OUT_ZIP), { recursive: true });
  fs.writeFileSync(OUT_ZIP, buffer);
  console.log(
    `Generated extension icons and packed ${OUT_ZIP} (${buffer.length.toLocaleString()} bytes)`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
