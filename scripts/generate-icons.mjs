// Génère des icônes PNG valides (192 et 512) sans dépendance externe.
// Design simple : fond vert foncé + pousse de plante blanche (tige + 2 feuilles).
import { deflateSync } from 'node:zlib'
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const outDir = resolve(__dirname, '..', 'public', 'icons')

// ---------- PNG encoding ----------
const CRC_TABLE = (() => {
  const t = new Int32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c
  }
  return t
})()

function crc32(buf) {
  let crc = -1
  for (let i = 0; i < buf.length; i++) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ buf[i]) & 0xff]
  return (crc ^ -1) >>> 0
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii')
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([len, typeBuf, data, crc])
}

function encodePNG(width, height, rgba) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // color type RGBA
  const raw = Buffer.alloc((width * 4 + 1) * height)
  let o = 0
  for (let y = 0; y < height; y++) {
    raw[o++] = 0 // filtre "none"
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      raw[o++] = rgba[i]
      raw[o++] = rgba[i + 1]
      raw[o++] = rgba[i + 2]
      raw[o++] = rgba[i + 3]
    }
  }
  const idat = deflateSync(raw, { level: 9 })
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))])
}

// ---------- Drawing ----------
function insideLeaf(px, py, cx, cy, rx, ry, angleDeg) {
  const a = (angleDeg * Math.PI) / 180
  const cos = Math.cos(a)
  const sin = Math.sin(a)
  const dx = px - cx
  const dy = py - cy
  const u = dx * cos + dy * sin
  const v = -dx * sin + dy * cos
  return (u * u) / (rx * rx) + (v * v) / (ry * ry) <= 1
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1
  const dy = y2 - y1
  const len2 = dx * dx + dy * dy
  let t = len2 ? ((px - x1) * dx + (py - y1) * dy) / len2 : 0
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))
}

function render(size) {
  const s = size
  const rgba = Buffer.alloc(s * s * 4)
  const bg = [20, 83, 45, 255] // #14532d
  const fg = [255, 255, 255, 255]

  // Fond
  for (let i = 0; i < s * s; i++) {
    rgba[i * 4] = bg[0]
    rgba[i * 4 + 1] = bg[1]
    rgba[i * 4 + 2] = bg[2]
    rgba[i * 4 + 3] = bg[3]
  }

  const set = (x, y, c) => {
    if (x < 0 || y < 0 || x >= s || y >= s) return
    const i = (y * s + x) * 4
    rgba[i] = c[0]
    rgba[i + 1] = c[1]
    rgba[i + 2] = c[2]
    rgba[i + 3] = c[3]
  }

  // Pousse de plante centrée
  const cx = s * 0.5
  const top = s * 0.2
  const bottom = s * 0.78

  // Tige
  const stemT = s * 0.045
  // Feuille gauche
  const leaf1 = { cx: s * 0.36, cy: s * 0.42, rx: s * 0.2, ry: s * 0.1, angle: -40 }
  // Feuille droite
  const leaf2 = { cx: s * 0.64, cy: s * 0.42, rx: s * 0.2, ry: s * 0.1, angle: 40 }

  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const px = x + 0.5
      const py = y + 0.5
      if (distToSegment(px, py, cx, top, cx, bottom) <= stemT) {
        set(x, y, fg)
      } else if (insideLeaf(px, py, leaf1.cx, leaf1.cy, leaf1.rx, leaf1.ry, leaf1.angle)) {
        set(x, y, fg)
      } else if (insideLeaf(px, py, leaf2.cx, leaf2.cy, leaf2.rx, leaf2.ry, leaf2.angle)) {
        set(x, y, fg)
      }
    }
  }

  return encodePNG(s, s, rgba)
}

mkdirSync(outDir, { recursive: true })
writeFileSync(resolve(outDir, 'icon-192.png'), render(192))
writeFileSync(resolve(outDir, 'icon-512.png'), render(512))
console.log('Icônes générées dans', outDir)
