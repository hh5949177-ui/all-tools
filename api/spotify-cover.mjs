#!/usr/bin/env node
// Renderer "Spotify Now Playing" — spotify-cover.mjs (ESM)
//
// Contoh:
//   node spotify-cover.mjs "https://open.spotify.com/track/6b3Ewe7Sdi1Q4ULmwF7Yf5"
//   node spotify-cover.mjs "https://open.spotify.com/track/<id>" -v v1 --progress 0.3 --volume 0.8
//   node spotify-cover.mjs "<url>" out.png --progress 0.5 --volume 0.43 --device iPhone --paused
//   (progress default 0.5 = tengah lagu; --elapsed / --remaining menimpa posisi)
//
// Data diambil dari halaman embed Spotify (__NEXT_DATA__): judul, artis, durasi,
// explicit, cover 640px, dan warna dominan cover (untuk kaca kartu + latar).
// URL yang didukung: open.spotify.com/track/<id> (dengan/tanpa /intl-xx/),
// spotify:track:<id>, atau track id polos 22 karakter.
//
// Pakai di kode lain:
//   import { renderFromUrl } from './cover.mjs';
//   const { path, track } = await renderFromUrl('https://open.spotify.com/track/...', 'out.png');

import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CACHE_DIR = path.join(process.env.TMPDIR || '/tmp', 'whya-spotify-cover-cache');

// ===== Font =====
// Font TIDAK dibundle — semua orang wajib download dulu (di-cache di .font-cache/)
// sebelum canvas digenerate. Sumber utama: cdn.jsdelivr.net (GitHub repo assets),
// fallback: raw.githubusercontent.com / statically.io. Font lokal ./fonts tidak dipakai.
const FONT_FAMILY = 'Segoe UI';
const FONT_FILES = ['segoeui.ttf', 'segoeuib.ttf', 'seguisb.ttf', 'segoeuil.ttf', 'segoeuisl.ttf'];
const FONT_CACHE_DIR = path.join(process.env.TMPDIR || '/tmp', 'whya-spotify-font-cache');
// "bungkus link font dalam cdnjsdelivr": jsdelivr = https://cdn.jsdelivr.net/gh/<user>/<repo>@<branch>/<path>
// (pakai @main biar ikut update file terbaru; fallback raw GitHub kalau jsdelivr blokir/limit)
const FONT_SOURCES = [
  (f) => `https://cdn.jsdelivr.net/gh/Napoleon-Fibonacci/assets@main/font/${f}`,
  (f) => `https://raw.githubusercontent.com/Napoleon-Fibonacci/assets/main/font/${f}`,
  (f) => `https://cdn.statically.io/gh/Napoleon-Fibonacci/assets/main/font/${f}`,
];
let fontState = { ready: false, downloading: false, promise: null, missing: [] };

// Download 1 file font: coba CDN jsdelivr dulu, lalu mirror raw GitHub; simpan ke cache.
// Tidak pernah pakai font lokal ./fonts — semua wajib download dari CDN.
async function downloadFontFile(file) {
  fs.mkdirSync(FONT_CACHE_DIR, { recursive: true });
  const dest = path.join(FONT_CACHE_DIR, file);
  let lastErr;
  for (const src of FONT_SOURCES) {
    const url = src(file);
    try {
      const buf = await fetchBody(url, { 'user-agent': UA }, 2);
      if (buf.length < 10000) throw new Error('file font terlalu kecil / tidak valid');
      fs.writeFileSync(dest, buf);
      return dest;
    } catch (e) {
      lastErr = e;
    }
  }
  const why = lastErr?.message || String(lastErr);
  throw new Error(`Gagal download font "${file}" dari CDN jsdelivr / GitHub: ${why}`);
}

// Wajib dipanggil sebelum generate canvas. Semua font harus sudah ada/cache atau
// di-download dulu ke .font-cache (CDN jsdelivr -> raw GitHub), baru didaftarkan
// ke GlobalFonts. Kalau gagal -> throw, canvas tidak dibuat.
export async function ensureFonts({ quiet = false } = {}) {
  if (fontState.ready) return fontState;
  if (fontState.downloading) return fontState.promise;
  fontState.downloading = true;
  fontState.promise = (async () => {
    try {
      const need = FONT_FILES.filter((f) => !fs.existsSync(path.join(FONT_CACHE_DIR, f)));
      if (need.length && !quiet) {
        console.log(`Download font (${need.length}/${FONT_FILES.length}) dari cdn.jsdelivr.net ...`);
      }
      // wajib semua font terunduh (paralel); kalau ada 1 gagal -> gagal semua
      const dl = await Promise.allSettled(need.map((f) => downloadFontFile(f)));
      const failed = dl.filter((r) => r.status === 'rejected').map((r) => r.reason?.message || String(r.reason));
      if (failed.length) {
        throw new Error(`Font belum siap (wajib download dulu sebelum generate canvas):\n- ${failed.join('\n- ')}`);
      }
      // daftarkan ke canvas dari cache
      const missing = [];
      for (const f of FONT_FILES) {
        const p = path.join(FONT_CACHE_DIR, f);
        if (fs.existsSync(p) && GlobalFonts.registerFromPath(p, FONT_FAMILY)) continue;
        missing.push(f);
      }
      fontState.missing = missing;
      if (missing.length) throw new Error(`Font gagal didaftarkan: ${missing.join(', ')}`);
      fontState.ready = true;
      fontState.downloading = false;
      if (!quiet) console.log(`Font siap (${FONT_FILES.length} file, cache: .font-cache)`);
      return fontState;
    } catch (e) {
      fontState.downloading = false;
      fontState.ready = false;
      throw e;
    }
  })();
  return fontState.promise;
}
const FONT = `"${FONT_FAMILY}", Arial, sans-serif`;

// ============================================================
//  Helper gambar
// ============================================================
function rr(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function rgba(r, g, b, a = 1) {
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

// Teks dengan letter-spacing: gambar per karakter (untuk cocokkan lebar exactly)
function spacedText(ctx, text, x, y, spacing, align = 'left') {
  ctx.textAlign = 'left';
  const chars = [...text];
  const ws = chars.map((ch) => ctx.measureText(ch).width + spacing);
  const total = ws.reduce((a, b) => a + b, 0) - spacing;
  let cx = align === 'right' ? x - total : align === 'center' ? x - total / 2 : x;
  chars.forEach((ch, i) => {
    ctx.fillText(ch, cx, y);
    cx += ws[i];
  });
}

function triangle(ctx, x, y, w, h, pointLeft, rad) {
  const P = pointLeft
    ? [[x, y + h / 2], [x + w, y], [x + w, y + h]]
    : [[x + w, y + h / 2], [x, y], [x, y + h]];
  ctx.beginPath();
  const n = P.length;
  for (let i = 0; i < n; i++) {
    const cur = P[i];
    const next = P[(i + 1) % n];
    if (i === 0) ctx.moveTo(cur[0], cur[1]);
    ctx.arcTo(cur[0], cur[1], next[0], next[1], rad);
  }
  ctx.closePath();
  ctx.fill();
}

// Speaker: kotak kiri + segitiga menghadap kanan
function speakerShape(ctx, bx, by, bw, bh, coneW, coneH) {
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.lineTo(bx + bw, by);
  ctx.lineTo(bx + bw + coneW, by - (coneH - bh) / 2);
  ctx.lineTo(bx + bw + coneW, by + bh + (coneH - bh) / 2);
  ctx.lineTo(bx + bw, by + bh);
  ctx.lineTo(bx, by + bh);
  ctx.closePath();
}

// Lingkaran penuh dengan celah di bawah (tanpa stroke sehingga tidak ada garis radial).
function drawRingGapped(ctx, cx, cy, r, w, gapAngle) {
  const a0 = gapAngle / 2;
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.arc(cx, cy, r, Math.PI / 2 + a0, Math.PI / 2 - a0 + 2 * Math.PI, false);
  ctx.stroke();
}

// ============================================================
//  Ambil data track dari Spotify
// ============================================================
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

export function parseTrackId(input) {
  const s = String(input || '').trim();
  let m = s.match(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/([A-Za-z0-9]+)/);
  if (m) return m[1];
  m = s.match(/spotify:track:([A-Za-z0-9]+)/);
  if (m) return m[1];
  if (/^[A-Za-z0-9]{22}$/.test(s)) return s;
  return null;
}

// fetch buat body (dengan timeout per percobaan + retry; koneksi ke Spotify kadang menggantung)
async function fetchBody(url, headers = {}, tries = 3) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    const ctrl = new AbortController();
    const to = setTimeout(() => ctrl.abort(), 15000);
    try {
      const res = await fetch(url, { headers, signal: ctrl.signal });
      if (res.status >= 500) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      clearTimeout(to);
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status}`);
        err.status = res.status;
        err.body = buf;
        throw err;
      }
      return buf;
    } catch (e) {
      clearTimeout(to);
      if (e.status) { // HTTP error non-retry
        const err = new Error(e.message);
        err.status = e.status;
        err.body = e.body;
        throw err;
      }
      lastErr = e;
      if (i < tries - 1) await new Promise((r) => setTimeout(r, 600 * (i + 1)));
    }
  }
  const why = lastErr?.name === 'AbortError' ? 'timeout' : (lastErr?.cause?.code || lastErr?.cause?.message || lastErr?.message || String(lastErr));
  throw new Error(`Gagal konek ke ${new URL(url).host} (${why})`);
}

// URL cover Spotify yang bentuknya https://image-cdn-*.spotifycdn.com/image/<id>
// bisa diakses juga lewat https://i.scdn.co/image/<id>. Kembalikan kandidat URL.
function mirrorCoverUrls(url) {
  const out = [url];
  const m = String(url).match(/^https?:\/\/[^/]+\/image\/([A-Za-z0-9]+)/);
  if (m) {
    out.push(`https://i.scdn.co/image/${m[1]}`);
    out.push(`https://image-cdn-fa.spotifycdn.com/image/${m[1]}`);
  }
  return [...new Set(out)];
}

export async function fetchTrack(input) {
  const id = parseTrackId(input);
  if (!id) throw new Error(`URL Spotify tidak valid: ${input}`);

  const url = `https://open.spotify.com/embed/track/${id}`;
  const html = (await fetchBody(url, { 'user-agent': UA, 'accept-language': 'en' })).toString('utf8');

  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) throw new Error('Data embed Spotify (__NEXT_DATA__) tidak ditemukan');
  let entity;
  try {
    const j = JSON.parse(m[1]);
    entity = j?.props?.pageProps?.state?.data?.entity;
  } catch {
    entity = null;
  }
  if (!entity || !entity.name) throw new Error('Track tidak ditemukan / tidak bisa diputar');

  const images = entity.visualIdentity?.image || [];
  const best = [...images].sort((a, b) => (b.maxWidth || 0) - (a.maxWidth || 0))[0];
  if (!best?.url) throw new Error('URL cover tidak ditemukan di data Spotify');

  const artists = (entity.artists || []).map((a) => a.name).filter(Boolean);
  // album: biasanya ada di metadata embed; kalau tidak, pakai tanggal rilis
  const album = entity.albumOfTrack?.name || entity.album?.name || null;
  const releaseDate = (entity.releaseDate?.isoString || '').slice(0, 4) || null;
  return {
    id,
    url,
    title: entity.title || entity.name,
    artists,
    artist: artists.join(', '),
    album,
    releaseDate,
    explicit: !!entity.isExplicit,
    durationMs: entity.duration || 0,
    coverUrl: best.url,
    accent: entity.visualIdentity?.backgroundBase || null,
  };
}

// ============================================================
//  Util waktu / angka
// ============================================================
function parseTimeSeconds(str) {
  const s = String(str).trim().replace(/^\u2212/, '-');
  const neg = s.startsWith('-');
  const body = neg ? s.slice(1) : s;
  if (/^\d+(\.\d+)?$/.test(body) && !body.includes(':')) {
    const v = Number(body);
    return neg ? -v : v; // angka polos = detik
  }
  const parts = body.split(':').map(Number);
  if (parts.some((n) => Number.isNaN(n))) return NaN;
  let sec = 0;
  for (const p of parts) sec = sec * 60 + p;
  return neg ? -sec : sec;
}

function fmtClock(sec) {
  sec = Math.max(0, Math.round(sec));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

// ============================================================
//  Analisis cover -> palet warna
// ============================================================
// RGB -> HSL
function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = (g - b) / d + (g < b ? 6 : 0); break;
      case g: h = (b - r) / d + 2; break;
      default: h = (r - g) / d + 4;
    }
    h /= 6;
  }
  return { h: h * 360, s: s * 100, l: l * 100 };
}

// HSL -> RGB
function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360 / 360; s = Math.max(0, Math.min(1, s / 100)); l = Math.max(0, Math.min(1, l / 100));
  const hue2rgb = (p, q, t) => {
    if (t < 0) t += 1; if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  let r, g, b;
  if (s === 0) { r = g = b = l; }
  else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3); g = hue2rgb(p, q, h); b = hue2rgb(p, q, h - 1 / 3);
  }
  return { r: r * 255, g: g * 255, b: b * 255 };
}

function analyzeCover(img) {
  const S = 64;
  const c = createCanvas(S, S);
  const x = c.getContext('2d');
  // crop tengah persegi supaya cover non-persegi tidak melar di analisis
  const iw = img.width, ih = img.height, side = Math.min(iw, ih);
  x.drawImage(img, (iw - side) / 2, (ih - side) / 2, side, side, 0, 0, S, S);
  const d = x.getImageData(0, 0, S, S).data;

  const lumOf = (c) => 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
  const satOf = (c) => Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);

  const buckets = new Map();
  let sumR = 0, sumG = 0, sumB = 0, n = 0, bright = 0, brightSat = 0;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    sumR += r; sumG += g; sumB += b; n++;
    // bucket 4-bit per channel (cukup kasar untuk mengelompokkan warna yang mirip)
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    let e = buckets.get(key);
    if (!e) { e = { n: 0, r: 0, g: 0, b: 0 }; buckets.set(key, e); }
    e.n++; e.r += r; e.g += g; e.b += b;
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    if (l > 48) {
      bright++;
      if (Math.max(r, g, b) - Math.min(r, g, b) > 18) brightSat++;
    }
  }
  const avg = { r: sumR / n, g: sumG / n, b: sumB / n };
  const all = [...buckets.values()]
    .map((e) => ({ r: e.r / e.n, g: e.g / e.n, b: e.b / e.n, n: e.n }))
    .sort((a, b) => b.n - a.n);
  for (const e of all) {
    e.lum = lumOf(e);
    e.hsl = rgbToHsl(e.r, e.g, e.b);
    e.sat = satOf(e);
  }

  // --- cari warna aksen (hue) dari piksel yang cukup berwarna ---
  // bobot: saturasi x proporsi piksel; abaikan bucket yang terlalu gelap (nyaris hitam)
  const colored = all
    .filter((t) => t.lum > 22 && t.hsl.s > 14 && t.sat > 14 && t.n >= n * 0.012)
    .map((t) => ({ ...t, w: t.hsl.s * Math.pow(t.n / n, 0.75) }));

  let hueSource = null;
  if (colored.length) {
    // pilih bucket berwarna paling dominan (bobot terbesar), lalu gabung bucket yang hue-nya dekat
    const top = [...colored].sort((a, b) => b.w - a.w)[0];
    let r = top.r * top.w, g = top.g * top.w, b = top.b * top.w, wsum = top.w;
    for (const t of colored) {
      if (t === top) continue;
      let dh = Math.abs(t.hsl.h - top.hsl.h);
      if (dh > 180) dh = 360 - dh;
      if (dh <= 40) { r += t.r * t.w; g += t.g * t.w; b += t.b * t.w; wsum += t.w; }
    }
    hueSource = { r: r / wsum, g: g / wsum, b: b / wsum };
  }

  // warna dasar: kalau ada warna, pakai itu; kalau tidak (cover abu-abu), pakai bucket dominan yang terang
  const topLum = all.slice(0, 14).find((t) => t.lum > 20) || all[0];
  let base;
  if (hueSource) {
    base = {
      r: hueSource.r * 0.6 + topLum.r * 0.4,
      g: hueSource.g * 0.6 + topLum.g * 0.4,
      b: hueSource.b * 0.6 + topLum.b * 0.4,
    };
  } else {
    base = { ...topLum };
  }

  // jadikan aksen HSL: hue & saturasi dari cover, lightness dinormalkan ke kisaran enak untuk bg
  const bHsl = rgbToHsl(base.r, base.g, base.b);
  const hasColor = bHsl.s >= 10;
  const accSat = hasColor ? Math.max(38, Math.min(74, bHsl.s * 1.45)) : 0;
  const accLight = hasColor
    ? Math.max(34, Math.min(58, bHsl.l * 0.95 + 16))
    : Math.max(18, Math.min(60, bHsl.l));
  const accent = hasColor ? hslToRgb(bHsl.h, accSat, accLight) : { ...base };

  return {
    avg,
    base,
    accent,
    hue: bHsl.h,
    sat: accSat,
    lum: lumOf(accent),
    neutral: !hasColor, // cover abu-abu total -> bg abu seperti No Pole
    light: bright / n > 0.3 && brightSat / Math.max(1, bright) < 0.25,
    dark: all[0].n >= n * 0.45 && all[0].lum < 20,
  };
}

// ============================================================
//  Background generatif — warna cover (gradient + glow) ala Spotify Now Playing
// ============================================================
function drawBackgroundGen(ctx, W, H, palette) {
  const { accent, hue, sat, neutral } = palette;
  ctx.save();

  if (neutral) {
    // cover monokrom: bg abu-abu halus seperti No Pole
    const base = ctx.createLinearGradient(0, 0, 0, H);
    base.addColorStop(0.00, 'rgb(158, 158, 160)');
    base.addColorStop(0.30, 'rgb(152, 152, 154)');
    base.addColorStop(0.55, 'rgb(150, 150, 152)');
    base.addColorStop(0.80, 'rgb(152, 152, 154)');
    base.addColorStop(0.87, 'rgb(150, 150, 152)');
    base.addColorStop(0.93, 'rgb(139, 139, 141)');
    base.addColorStop(1.00, 'rgb(127, 127, 130)');
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
    return;
  }

  // palet dari hue cover: gelap pekat (atas) -> warna cover lebih terang (bawah)
  const c = (l, s = sat, h = hue) => {
    const rgb = hslToRgb(h, s, l);
    return rgba(Math.round(rgb.r), Math.round(rgb.g), Math.round(rgb.b));
  };
  const base = ctx.createLinearGradient(0, 0, 0, H);
  base.addColorStop(0.00, c(22, sat * 0.92));
  base.addColorStop(0.35, c(18, sat * 0.95));
  base.addColorStop(0.62, c(13, sat * 0.92));
  base.addColorStop(0.86, c(11, sat * 0.88));
  base.addColorStop(1.00, c(9, sat * 0.85));
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, W, H);

  // glow: warna yang lebih terang & jenuh — besar di kanan-bawah, lembut di kiri-atas (bias kaca)
  const glow = (cx, cy, rad, l, s, a) => {
    const col = hslToRgb(hue + (hue > 180 ? -12 : 12), Math.min(92, s), l);
    const g2 = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
    g2.addColorStop(0, rgba(Math.round(col.r), Math.round(col.g), Math.round(col.b), a));
    g2.addColorStop(0.55, rgba(Math.round(col.r), Math.round(col.g), Math.round(col.b), a * 0.45));
    g2.addColorStop(1, rgba(Math.round(col.r), Math.round(col.g), Math.round(col.b), 0));
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, W, H);
  };
  glow(W * 0.86, H * 0.92, W * 1.05, 40, sat + 14, 0.65);
  glow(W * 0.10, H * 0.08, W * 0.95, 40, sat + 6, 0.40);
  glow(W * 0.96, H * 0.22, W * 0.75, 46, Math.max(20, sat - 10), 0.32);
  glow(W * 0.00, H * 0.70, W * 0.80, 36, Math.max(20, sat - 6), 0.30);

  ctx.restore();
}

// ============================================================
//  Kartu kaca + cover
// ============================================================
function drawCardGen(ctx, W, H, card, coverRect, coverImg, palette, drawUI, tx) {
  const { x, y, w, h, r } = card;
  const { accent } = palette;
  const tor = (a) => rgba(accent.r, accent.g, accent.b, a);
  const scale = tx ? tx.scale : 1;
  const origin = tx ? tx.origin : { x: 0, y: 0 };

  ctx.save();
  rr(ctx, x, y, w, h, r);
  ctx.clip();
  // Konten digambar dalam koordinat absolut kartu (posisi sudah di-center oleh layout).
  // scale/origin hanya transform opsional bila suatu saat kartu di-resize.
  if (scale !== 1 || origin.x || origin.y) {
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.translate(-origin.x, -origin.y);
  }

  // 1) Kaca gelap translusen bernuansa warna cover
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0.0, rgba(16, 15, 20, 0.965));
  g.addColorStop(0.5, rgba(13, 12, 17, 0.95));
  g.addColorStop(1.0, rgba(10, 10, 14, 0.965));
  ctx.fillStyle = g;
  ctx.fillRect(x - 50, y - 50, w + 100, h + 100);

  // glow lembut di belakang cover + di bawah kartu
  const ga = palette.dark ? 1.35 : 1.0;
  const gl = (cx, cy, rad, a) => {
    const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
    rg.addColorStop(0, tor(a));
    rg.addColorStop(0.55, tor(a * 0.38));
    rg.addColorStop(1, tor(0));
    ctx.fillStyle = rg;
    ctx.fillRect(x - 50, y - 50, w + 100, h + 100);
  };
  gl(coverRect.x + coverRect.w * 0.5, coverRect.y + coverRect.h * 0.22, w * 0.95, 0.50 * ga);
  gl(coverRect.x + coverRect.w * 0.5, coverRect.y + coverRect.h + 70, w * 0.85, 0.22 * ga);
  gl(x + w * 0.24, y + h * 0.87, w * 0.60, 0.22 * ga);

  // 2) Cover (rounded clip, crop-center kalau rasio beda)
  ctx.save();
  rr(ctx, coverRect.x, coverRect.y, coverRect.w, coverRect.h, coverRect.r);
  ctx.clip();
  drawCoverFit(ctx, coverImg, coverRect);
  ctx.restore();

  // 3) UI
  drawUI(ctx);

  ctx.restore();
}

function drawCoverFit(ctx, img, rect) {
  const iw = img.width, ih = img.height;
  const ir = iw / ih, rr2 = rect.w / rect.h;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (Math.abs(ir - rr2) < 0.01) {
    ctx.drawImage(img, rect.x, rect.y, rect.w, rect.h);
  } else {
    // object-fit: cover (crop tengah)
    let sw, sh, sx, sy;
    if (ir > rr2) { sh = ih; sw = ih * rr2; sx = (iw - sw) / 2; sy = 0; }
    else { sw = iw; sh = iw / rr2; sx = 0; sy = (ih - sh) / 2; }
    ctx.drawImage(img, sx, sy, sw, sh, rect.x, rect.y, rect.w, rect.h);
  }
}

// ============================================================
//  Varian 1: No Pole (736x1308) — layout dari contoh/iphone spotify no pole.jpg
// ============================================================
// Layout asli (koordinat referensi, acuan kartu di atas) -> dipakai sbg local-space UI.
const NOPOLE = {
  name: 'nopole',
  width: 736,
  height: 1308,
  card: { x: 71, y: 47, w: 594, h: 1058, r: 70 },
  cover: { x: 116, y: 94, w: 504, h: 499, r: 12 },
};

// Kartu diposisikan DI TENGAH kanvas secara vertikal (tidak terlalu atas).
function centeredNopole() {
  const y = Math.round((NOPOLE.height - NOPOLE.card.h) / 2);
  return {
    card: { ...NOPOLE.card, y },
    cover: { ...NOPOLE.cover },
    scale: 1,
    // UI v1 digambar relatif terhadap card (x=71, y=47); untuk center, origin UI = (0,0)
    origin: { x: 0, y: 0 },
    uiOffset: { x: 0, y: y - NOPOLE.card.y },
  };
}

// Kartu v2: tetap ukuran referensi, diposisikan tengah kanvas vertikal.
function centeredStarboy() {
  const x = STARBOY.card.x;
  const y = Math.round((STARBOY.height - STARBOY.card.h) / 2);
  return {
    card: { ...STARBOY.card, x, y },
    cover: { ...STARBOY.cover },
    scale: 1,
    origin: { x: 0, y: 0 },
    uiOffset: { x: 0, y: y - STARBOY.card.y },
  };
}

function drawBackgroundNoPole(ctx, src, W, H) {
  ctx.save();
  const base = ctx.createLinearGradient(0, 0, 0, H);
  base.addColorStop(0.000, 'rgb(157, 157, 157)');
  base.addColorStop(0.300, 'rgb(151, 151, 151)');
  base.addColorStop(0.550, 'rgb(150, 150, 150)');
  base.addColorStop(0.800, 'rgb(152, 152, 152)');
  base.addColorStop(0.870, 'rgb(151, 151, 151)');
  base.addColorStop(0.930, 'rgb(141, 141, 141)');
  base.addColorStop(1.000, 'rgb(130, 130, 130)');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, W, H);
  // pantulan bawah hanya kalau ada aset bgbottom (khusus cover No Pole aslinya)
  if (src && src.bgbottom) ctx.drawImage(src.bgbottom, 0, H - src.bgbottom.height, W, src.bgbottom.height);
  ctx.restore();
}

function drawUINoPole(ctx, TRACK) {
  ctx.save();
  ctx.textBaseline = 'alphabetic';

  // ===== Judul =====
  ctx.fillStyle = rgba(252, 250, 250, 0.98);
  ctx.font = `600 26px ${FONT}`;
  ctx.textAlign = 'left';
  spacedText(ctx, TRACK.title, 117, 661.5, 0.05);

  // ===== Badge E =====
  if (TRACK.explicit) {
    const tw = ctx.measureText(TRACK.title).width;
    const bx = 117 + tw + 13;
    rr(ctx, bx, 642, 19, 19, 4.5);
    ctx.fillStyle = rgba(240, 238, 238, 1);
    ctx.fill();
    ctx.fillStyle = rgba(40, 40, 42, 1);
    ctx.font = `700 11px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('E', bx + 9.5, 656.5);
  }

  // ===== Subtitle =====
  ctx.textAlign = 'left';
  ctx.fillStyle = rgba(186, 186, 194, 0.88);
  ctx.font = `400 25px ${FONT}`;
  spacedText(ctx, TRACK.subtitle, 117.5, 692, 0.76);

  // ===== Equalizer =====
  drawEqualizer(ctx, 581, 653);

  // ===== Progress bar =====
  const barX = 116.5, barY = 735.5, barH = 12, trackRight = 618.5;
  const barW = trackRight - barX;
  rr(ctx, barX, barY, barW, barH, 6);
  ctx.fillStyle = rgba(255, 255, 255, 0.20);
  ctx.fill();
  rr(ctx, barX, barY, Math.max(barH, barW * TRACK.progress), barH, 6);
  ctx.fillStyle = rgba(246, 250, 255, 0.94);
  ctx.fill();

  // ===== Waktu =====
  ctx.fillStyle = rgba(255, 255, 255, 0.74);
  ctx.font = `400 22px ${FONT}`;
  ctx.textAlign = 'left';
  spacedText(ctx, TRACK.elapsed, 116, 782, 1.75);
  spacedText(ctx, TRACK.remaining, 620, 782, 1.75, 'right');

  // ===== Kontrol playback =====
  ctx.fillStyle = rgba(255, 255, 255, 0.97);
  drawPrevNoPole(ctx, 186, 832);
  if (TRACK.paused) {
    drawPlayNoPole(ctx, 368, 851);
  } else {
    rr(ctx, 345, 821, 17, 61, 4.5);
    ctx.fill();
    rr(ctx, 373, 821, 17, 61, 4.5);
    ctx.fill();
  }
  drawNextNoPole(ctx, 482, 832);

  // ===== Volume =====
  drawSpeakerSmallNoPole(ctx);
  const volX = 163, volY = 953.5, volH = 13, volRight = 557;
  const volW = volRight - volX;
  rr(ctx, volX, volY, volW, volH, 6.5);
  ctx.fillStyle = rgba(255, 255, 255, 0.22);
  ctx.fill();
  rr(ctx, volX, volY, Math.max(volH, volW * TRACK.volume), volH, 6.5);
  ctx.fillStyle = rgba(240, 246, 244, 0.90);
  ctx.fill();
  drawSpeakerLargeNoPole(ctx);

  // ===== Pill device =====
  rr(ctx, 290, 1001, 157, 60, 30);
  ctx.fillStyle = rgba(255, 255, 255, 0.14);
  ctx.fill();
  drawAirplayNoPole(ctx, 327.5, 1030.5);
  ctx.fillStyle = rgba(250, 248, 248, 0.96);
  ctx.font = `400 24px ${FONT}`;
  spacedText(ctx, TRACK.device, 355, 1039.5, -0.15);

  ctx.restore();
}

function drawEqualizer(ctx, x0, top) {
  ctx.save();
  ctx.fillStyle = rgba(154, 182, 166, 0.88);
  const bars = [
    [0, 0, 4, 30],
    [7, 12, 4, 6],
    [13, 8, 4, 15],
    [20, 6, 4, 18],
    [27, 7, 4, 16],
    [34, 9, 4, 12],
  ];
  for (const [dx, dy, bw, bh] of bars) {
    rr(ctx, x0 + dx, top + dy, bw, bh, 1.6);
    ctx.fill();
  }
  ctx.restore();
}

function drawPrevNoPole(ctx, x, y) {
  triangle(ctx, x, y, 34, 38, true, 3.5);
  triangle(ctx, x + 33, y, 34, 38, true, 3.5);
}

function drawNextNoPole(ctx, x, y) {
  triangle(ctx, x, y, 34, 38, false, 3.5);
  triangle(ctx, x + 33, y, 34, 38, false, 3.5);
}

function drawPlayNoPole(ctx, cx, cy) {
  ctx.save();
  ctx.fillStyle = rgba(255, 255, 255, 0.97);
  ctx.beginPath();
  ctx.moveTo(cx - 18, cy - 30);
  ctx.lineTo(cx + 28, cy);
  ctx.lineTo(cx - 18, cy + 30);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawSpeakerSmallNoPole(ctx) {
  ctx.save();
  ctx.fillStyle = rgba(190, 198, 192, 0.66);
  speakerShape(ctx, 119, 957, 8, 5, 9, 23);
  ctx.fill();
  ctx.restore();
}

function drawSpeakerLargeNoPole(ctx) {
  ctx.save();
  ctx.fillStyle = rgba(214, 218, 214, 0.86);
  speakerShape(ctx, 581.5, 956.5, 8, 6, 9, 24);
  ctx.fill();

  ctx.strokeStyle = rgba(214, 218, 214, 0.84);
  ctx.lineCap = 'round';
  for (const [radius, width, a0] of [[6.5, 3.0, 0.75], [11.5, 3.0, 0.75], [16.5, 3.0, 0.75]]) {
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.arc(597.5, 960, radius, -a0, a0);
    ctx.stroke();
  }
  ctx.restore();
}

// AirPlay: 3 busur lingkaran hampir penuh (terbuka di bawah) + segitiga menumpuk di bawah.
function drawAirplayNoPole(ctx, cx, cy) {
  ctx.save();
  ctx.strokeStyle = rgba(250, 248, 248, 0.96);
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'butt';
  for (const r of [12.5, 8.6, 4.5]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, Math.PI - 1.05, 1.05, false);
    ctx.stroke();
  }
  ctx.fillStyle = rgba(250, 248, 248, 0.97);
  ctx.beginPath();
  ctx.moveTo(cx, cy + 1);
  ctx.lineTo(cx - 9.5, cy + 15.5);
  ctx.lineTo(cx + 9.5, cy + 15.5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// ============================================================
//  Varian 2: Starboy (672x1195) — layout dari contoh/Sampul Album.jpg
// ============================================================
const STARBOY = {
  name: 'starboy',
  width: 672,
  height: 1195,
  card: { x: 55.75, y: 139.25, w: 562.75, h: 916, r: 68 },
  cover: { x: 94, y: 178, w: 486, h: 484, r: 10 },
};

function drawUIStarboy(ctx, TRACK) {
  ctx.save();
  ctx.textBaseline = 'alphabetic';

  // ===== Label device =====
  ctx.fillStyle = rgba(225, 227, 226, 0.74);
  ctx.font = `600 18px ${FONT}`;
  spacedText(ctx, TRACK.device, 96, 697.5, 1.2);

  // ===== Judul =====
  ctx.fillStyle = rgba(255, 255, 255, 1);
  ctx.font = `700 27px ${FONT}`;
  ctx.textAlign = 'left';
  spacedText(ctx, TRACK.title, 96, 729, 0);

  // ===== Badge E =====
  if (TRACK.explicit) {
    const tw = ctx.measureText(TRACK.title).width;
    const bx = 96 + tw + 12;
    rr(ctx, bx, 710, 20, 20, 4.5);
    ctx.fillStyle = rgba(255, 255, 255, 1);
    ctx.fill();
    ctx.fillStyle = rgba(24, 24, 24, 1);
    ctx.font = `700 13px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('E', bx + 10, 725.5);
  }

  // ===== Subtitle =====
  ctx.textAlign = 'left';
  ctx.fillStyle = rgba(255, 255, 255, 1);
  ctx.font = `400 27.1px ${FONT}`;
  spacedText(ctx, TRACK.subtitle, 96, 762.3, 0.28);

  // ===== AirPlay (kanan atas) =====
  drawAirplayStarboy(ctx, 550.5, 724);

  // ===== Progress bar =====
  const barX = 94, barY = 801.2, barH = 6.4, trackRight = 579;
  const barW = trackRight - barX;
  rr(ctx, barX, barY, barW, barH, barH / 2);
  ctx.fillStyle = rgba(255, 255, 255, 0.265);
  ctx.fill();
  rr(ctx, barX, barY, Math.max(barH, barW * TRACK.progress), barH, barH / 2);
  ctx.fillStyle = rgba(255, 255, 255, 0.97);
  ctx.fill();

  // ===== Waktu =====
  ctx.fillStyle = rgba(255, 255, 255, 0.295);
  ctx.font = `400 20px ${FONT}`;
  ctx.textAlign = 'left';
  spacedText(ctx, TRACK.elapsed, 96, 837, 0.65);
  spacedText(ctx, TRACK.remaining, 578.5, 837, 0.0, 'right');

  // ===== Kontrol playback =====
  if (TRACK.paused) {
    ctx.fillStyle = rgba(255, 255, 255, 0.97);
    drawPlayStarboy(ctx, 336, 893);
  } else {
    ctx.fillStyle = rgba(255, 255, 255, 1);
    rr(ctx, 317, 867, 15.5, 52.5, 4.5);
    ctx.fill();
    rr(ctx, 341, 867, 15, 52.5, 4.5);
    ctx.fill();
  }
  ctx.fillStyle = rgba(255, 255, 255, 0.165);
  drawPrevStarboy(ctx, 168, 877);
  drawNextStarboy(ctx, 450, 877);

  // ===== Volume =====
  drawSpeakerSmallStarboy(ctx);
  const volX = 166.5, volY = 976.2, volH = 6.8, volRight = 507.5;
  const volW = volRight - volX;
  rr(ctx, volX, volY, volW, volH, volH / 2);
  ctx.fillStyle = rgba(255, 255, 255, 0.27);
  ctx.fill();
  rr(ctx, volX, volY, Math.max(volH, volW * TRACK.volume), volH, volH / 2);
  ctx.fillStyle = rgba(255, 255, 255, 0.95);
  ctx.fill();
  // Knob
  ctx.fillStyle = rgba(255, 255, 255, 1);
  ctx.beginPath();
  ctx.arc(312.5, 980, 18.5, 0, Math.PI * 2);
  ctx.fill();
  drawSpeakerLargeStarboy(ctx);

  ctx.restore();
}

function drawPrevStarboy(ctx, x, y) {
  triangle(ctx, x, y, 26.5, 31.5, true, 2.5);
  triangle(ctx, x + 28.5, y, 26.5, 31.5, true, 2.5);
}

function drawNextStarboy(ctx, x, y) {
  triangle(ctx, x, y, 26.5, 31.5, false, 2.5);
  triangle(ctx, x + 28.5, y, 26.5, 31.5, false, 2.5);
}

function drawPlayStarboy(ctx, cx, cy) {
  ctx.save();
  ctx.fillStyle = rgba(255, 255, 255, 0.97);
  ctx.beginPath();
  ctx.moveTo(cx - 15, cy - 27);
  ctx.lineTo(cx + 23, cy);
  ctx.lineTo(cx - 15, cy + 27);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawSpeakerSmallStarboy(ctx) {
  ctx.save();
  ctx.fillStyle = rgba(255, 255, 255, 0.295);
  speakerShape(ctx, 118.5, 976, 7.5, 7.5, 15.5, 24.5);
  ctx.fill();
  ctx.strokeStyle = rgba(255, 255, 255, 0.295);
  ctx.lineCap = 'round';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(136.5, 980.5, 5.5, -0.7, 0.7);
  ctx.stroke();
  ctx.restore();
}

function drawSpeakerLargeStarboy(ctx) {
  ctx.save();
  ctx.fillStyle = rgba(255, 255, 255, 0.30);
  speakerShape(ctx, 525.5, 976.5, 7.5, 7.5, 15.5, 24.5);
  ctx.fill();

  ctx.strokeStyle = rgba(255, 255, 255, 0.30);
  ctx.lineCap = 'round';
  for (const [radius, width, a0] of [[6.5, 2.7, 0.72], [12.5, 2.7, 0.72]]) {
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.arc(547, 980.5, radius, -a0, a0);
    ctx.stroke();
  }
  ctx.restore();
}

// AirPlay: 3 busur lingkaran + segitiga di bawah
function drawAirplayStarboy(ctx, cx, cy) {
  ctx.save();
  ctx.strokeStyle = rgba(255, 255, 255, 1);
  ctx.lineWidth = 2.9;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  drawRingGapped(ctx, cx, cy, 14.0, 2.9, 1.38);
  drawRingGapped(ctx, cx, cy, 9.3, 2.9, 1.5);
  drawRingGapped(ctx, cx, cy, 5.0, 2.7, 1.3);
  ctx.fillStyle = rgba(255, 255, 255, 1);
  ctx.beginPath();
  ctx.moveTo(cx, cy - 0.6);
  ctx.lineTo(cx - 9.5, cy + 15.4);
  ctx.lineTo(cx + 9.5, cy + 15.4);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// ============================================================
//  Varian registry
// ============================================================
export const VARIANTS = {
  nopole: {
    ...NOPOLE,
    // pakai bgbottom statis kalau ada; kalau tidak, fallback ke bg generatif
    drawBackground: (ctx, src, W, H, palette) => {
      if (src && src.bgbottom) drawBackgroundNoPole(ctx, src, W, H);
      else drawBackgroundGen(ctx, W, H, palette);
    },
    drawUI: drawUINoPole,
  },
  starboy: {
    ...STARBOY,
    drawBackground: (ctx, _src, W, H, palette) => drawBackgroundGen(ctx, W, H, palette),
    drawUI: drawUIStarboy,
  },
};

// Alias nama template: v1 = No Pole (736x1308, pill device, equalizer),
// v2 = Starboy (672x1195, label iPhone di atas judul, AirPlay kanan-atas)
const VARIANT_ALIASES = {
  v1: 'nopole',
  v2: 'starboy',
  nopole: 'nopole',
  starboy: 'starboy',
  'no-pole': 'nopole',
  'no_pole': 'nopole',
};
const VARIANT_PICKS = ['v1', 'v2'];

export function resolveVariant(name) {
  const n = String(name == null ? '' : name).trim().toLowerCase();
  if (!n) return null;
  return VARIANT_ALIASES[n] || null;
}

// Default progress: tengah lagu (0.5) kalau tidak ada --progress/--elapsed/--remaining.
const DEFAULT_PROGRESS = 0.5;

function buildTrackInfo(track, opts, variant) {
  const durSec = track.durationMs / 1000;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const hasElapsed = opts.elapsedSec != null;
  const hasRemaining = opts.remainingSec != null;
  const hasProgress = opts.progress != null;

  let progress;
  let elapsedSec;
  let remainingSec;

  if (hasElapsed) {
    // --elapsed menentukan posisi; progress ikut kalau tidak di-override
    elapsedSec = clamp(opts.elapsedSec, 0, durSec > 0 ? durSec : opts.elapsedSec);
    progress = durSec > 0 ? clamp(elapsedSec / durSec, 0, 1) : 0;
    remainingSec = hasRemaining ? -Math.abs(opts.remainingSec) : -(durSec - elapsedSec);
  } else if (hasRemaining) {
    // --remaining menentukan sisa; elapsed = durasi - sisa
    const rem = Math.abs(opts.remainingSec);
    elapsedSec = clamp(durSec - rem, 0, durSec > 0 ? durSec : 0);
    progress = durSec > 0 ? clamp(elapsedSec / durSec, 0, 1) : 0;
    remainingSec = -rem;
  } else {
    // --progress atau default 0.5 (tengah lagu)
    progress = hasProgress ? clamp(opts.progress, 0, 1) : DEFAULT_PROGRESS;
    elapsedSec = durSec > 0 ? durSec * progress : 0;
    remainingSec = -(durSec - elapsedSec);
  }
  if (hasProgress) {
    // --progress selalu menang untuk posisi bar; label waktu ikut progress
    progress = clamp(opts.progress, 0, 1);
    elapsedSec = durSec > 0 ? durSec * progress : 0;
    remainingSec = -(durSec - elapsedSec);
  }
  // subtitle: artis — album (Starboy style) kalau album diketahui, kalau tidak cukup artis;
  // No Pole versi asli pakai "•" (bullet)
  const sep = variant === 'nopole' ? '\u2022' : '\u2014';
  const artistLine = Array.isArray(track.artists) && track.artists.length
    ? track.artists.join(', ')
    : (track.artist || '');
  const subtitle = opts.subtitle != null
    ? opts.subtitle
    : [artistLine, track.album].filter(Boolean).join(` ${sep} `);
  return {
    title: track.title,
    explicit: track.explicit,
    subtitle,
    elapsed: fmtClock(elapsedSec),
    remaining: `\u2212${fmtClock(Math.abs(remainingSec))}`,
    progress,
    volume: clamp(opts.volume ?? 0.43, 0, 1),
    device: opts.device || 'iPhone',
    paused: !!opts.paused,
    variant,
  };
}

// ============================================================
//  Render utama (dari URL atau objek track)
// ============================================================
// track: { title, artist/artists, durationMs, explicit, coverUrl | coverFile | coverImage }
export async function renderTrack(track, outPath, options = {}) {
  const pick = options.variant || process.env.COVER_VARIANT || 'v2';
  const variantName = resolveVariant(pick);
  if (!variantName) throw new Error(`Template tidak dikenal: "${pick}" (pilih: ${VARIANT_PICKS.join(' / ')} — v1 No Pole, v2 Starboy)`);
  const variant = VARIANTS[variantName];

  // WAJIB: semua orang download font dulu (ke .font-cache) sebelum canvas digenerate.
  // Kalau download gagal -> error, canvas tidak dibuat.
  await ensureFonts({ quiet: !!options.quietFonts });

  let coverImg;
  if (track.coverImage) {
    coverImg = track.coverImage;
  } else if (track.coverFile) {
    coverImg = await loadImage(track.coverFile);
  } else if (track.coverUrl) {
    if (track.coverUrl.startsWith('data:')) {
      coverImg = await loadImage(Buffer.from(track.coverUrl.split(',')[1], 'base64'));
    } else {
      fs.mkdirSync(CACHE_DIR, { recursive: true });
      const coverFile = path.join(CACHE_DIR, `cover-${String(track.id || 'track').replace(/[^a-zA-Z0-9_-]/g, '')}.jpg`);
      // coba URL asli dulu, lalu mirror i.scdn.co (kadang salah satu host timeout)
      const urls = mirrorCoverUrls(track.coverUrl);
      let lastErr;
      for (const u of urls) {
        try { fs.writeFileSync(coverFile, await fetchBody(u, { 'user-agent': UA })); lastErr = null; break; }
        catch (e) { lastErr = e; }
      }
      if (lastErr) throw lastErr;
      coverImg = await loadImage(coverFile);
    }
  } else {
    throw new Error('Track butuh coverUrl, coverFile, atau coverImage');
  }

  const palette = analyzeCover(coverImg);
  const W = variant.width, H = variant.height;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  // bgbottom (pantulan warna) cuma cocok untuk cover No Pole; deteksi lewat judul track
  const src = {};
  const isNoPoleTrack = /no\s*pole/i.test(String(track.title || ''));
  if (variantName === 'nopole' && isNoPoleTrack && fs.existsSync(path.join(__dirname, 'assets', 'bgbottom.png'))) {
    src.bgbottom = await loadImage(path.join(__dirname, 'assets', 'bgbottom.png'));
  }
  const TRACK = buildTrackInfo(track, options, variantName);

  variant.drawBackground(ctx, src, W, H, palette);
  // posisi kartu: center vertikal (default) — v1 & v2 sama-sama di tengah, tidak terlalu atas
  const layout = options.layout === 'top'
    ? { card: variant.card, cover: variant.cover, scale: 1, origin: { x: 0, y: 0 }, uiOffset: { x: 0, y: 0 } }
    : (variantName === 'nopole' ? centeredNopole() : centeredStarboy());
  const rect = { ...layout.card };
  const coverRect = {
    x: layout.cover.x + layout.uiOffset.x,
    y: layout.cover.y + layout.uiOffset.y,
    w: layout.cover.w,
    h: layout.cover.h,
    r: layout.cover.r,
  };
  const tx = { scale: layout.scale || 1, origin: layout.origin || { x: 0, y: 0 } };
  drawCardGen(ctx, W, H, rect, coverRect, coverImg, palette, (c) => {
    c.save();
    // UI digambar di koordinat referensi (kartu asli di atas) lalu geser sebesar delta kartu,
    // jadi semua elemen UI ikut turun bareng kartu yang di-center.
    c.translate(layout.uiOffset.x, layout.uiOffset.y);
    variant.drawUI(c, TRACK);
    c.restore();
  }, tx);

  fs.writeFileSync(outPath, canvas.toBuffer('image/png'));
  return { path: outPath, track, palette, TRACK };
}

export async function renderFromUrl(url, outPath, options = {}) {
  const track = await fetchTrack(url);
  return renderTrack(track, outPath, options);
}

// ============================================================
//  CLI
// ============================================================
function usage() {
  console.log(`Pakai:
  node spotify-cover.mjs <spotify-url> [out.png] [opsi]

Opsi:
  --out <file>        default: "<judul-slug>.png" di folder ini
  --file track.json   pakai data track lokal (JSON), tanpa fetch Spotify
  --progress 0.5      posisi bar 0..1 (0 = awal, 0.5 = tengah, 1 = akhir) [default: 0.5 = tengah lagu]
  --volume 0.43       volume 0..1 (0 = bisu, 1 = penuh) [default: 0.43]
  --elapsed 0:12      waktu berjalan, menimpa posisi (boleh detik: 12)
  --remaining 3:20    sisa waktu, ditampilkan "−3:20" (menimpa posisi)
  --device iPhone     label perangkat (default iPhone)
  --subtitle "A — B"  timpa baris artis/album manual (default: artis + album)
  --paused            ikon play, bukan pause
  -v, --template <t>  v1 = No Pole (736x1308, pill device, equalizer)
                      v2 = Starboy (672x1195, label iPhone di atas judul, AirPlay kanan-atas) [default: v2]
                      (alias: --variant, -t, --template; nama nopole/starboy juga diterima)
  --layout center|top posisi kartu: center = di tengah kanvas (default), top = seperti referensi asli
  --json              cetak metadata track + palet setelah render

Font:
  Font (Segoe UI .ttf) TIDAK dibundel. Sebelum canvas digenerate, script otomatis
  download font dari CDN jsdelivr (fallback raw GitHub) ke folder .font-cache/:
    https://cdn.jsdelivr.net/gh/Napoleon-Fibonacci/assets@main/font/segoeui.ttf
    https://cdn.jsdelivr.net/gh/Napoleon-Fibonacci/assets@main/font/seguisb.ttf
    https://cdn.jsdelivr.net/gh/Napoleon-Fibonacci/assets@main/font/segoeuib.ttf
    https://cdn.jsdelivr.net/gh/Napoleon-Fibonacci/assets@main/font/segoeuil.ttf
    https://cdn.jsdelivr.net/gh/Napoleon-Fibonacci/assets@main/font/segoeuisl.ttf
  Kalau download gagal -> canvas tidak dibuat (error). Font sudah di-cache -> tidak download ulang.

Contoh:
  node spotify-cover.mjs "https://open.spotify.com/track/6b3Ewe7Sdi1Q4ULmwF7Yf5"
  node spotify-cover.mjs "https://open.spotify.com/track/6b3Ewe7Sdi1Q4ULmwF7Yf5" -v v1 --progress 0.3 --volume 0.8
  node spotify-cover.mjs "https://open.spotify.com/track/6b3Ewe7Sdi1Q4ULmwF7Yf5" -v v2 --progress 0.75 --volume 0.6 --out b.png`);
}

function parseCli(argv) {
  const pos = [];
  const opt = {};
  const pick = (i, flag) => {
    const val = argv[i];
    if (val === undefined || val.startsWith('-')) throw new Error(`Opsi ${flag} butuh nilai (v1 / v2)`);
    return val;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') { opt.help = true; continue; }
    if (a === '--paused') { opt.paused = true; continue; }
    if (a === '--json') { opt.json = true; continue; }
    if (a === '--file') { opt.file = argv[++i]; continue; }
    // template / varian: -v v1, --template v2, --variant v1, -t v2
    if (a === '-v' || a === '-t' || a === '--template' || a === '--variant') { opt.variant = pick(++i, a); continue; }
    if (a.startsWith('--template=')) { opt.variant = a.slice('--template='.length); continue; }
    if (a.startsWith('--variant=')) { opt.variant = a.slice('--variant='.length); continue; }
    let m;
    if ((m = a.match(/^-(?:v|t)(?:=|)(.+)$/))) { opt.variant = m[1]; continue; } // -vv1 / -tv2 / -v=v1
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const val = argv[++i];
      if (val === undefined) throw new Error(`Opsi ${a} butuh nilai`);
      opt[key] = val;
      continue;
    }
    pos.push(a);
  }
  return { pos, opt };
}

function slugify(s) {
  return (String(s || 'cover').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48)) || 'cover';
}

async function main() {
  const { pos, opt } = parseCli(process.argv.slice(2));
  if (opt.help || (!pos.length && !opt.file)) { usage(); return; }

  // Step 0: font wajib download dulu (cdn.jsdelivr.net -> raw GitHub), baru boleh lanjut.
  await ensureFonts();

  const target = opt.file || pos[0];
  let outPath = opt.out || opt.output;
  let positional = pos.slice(opt.file ? 0 : 1);
  if (!outPath && positional.length) {
    // argumen pertama setelah URL dianggap out.png kalau berekstensi gambar
    if (/\.(png|jpe?g|webp)$/i.test(positional[0])) outPath = positional.shift();
  }
  if (!outPath && positional.length) throw new Error(`Argumen tidak dikenal: ${positional[0]}`);

  const pickName = opt.variant || process.env.COVER_VARIANT || 'v2';
  const variantName = resolveVariant(pickName);
  if (!variantName) throw new Error(`Template tidak dikenal: "${pickName}" (pilih: v1 / v2)`);
  const options = {
    variant: variantName,
  };
  if (opt.elapsed != null) {
    const v = parseTimeSeconds(opt.elapsed);
    if (Number.isNaN(v)) throw new Error(`--elapsed tidak valid: ${opt.elapsed}`);
    options.elapsedSec = Math.abs(v);
  }
  if (opt.remaining != null) {
    const v = parseTimeSeconds(opt.remaining);
    if (Number.isNaN(v)) throw new Error(`--remaining tidak valid: ${opt.remaining}`);
    options.remainingSec = Math.abs(v);
  }
  if (opt.progress != null) {
    const v = Number(opt.progress);
    if (Number.isNaN(v)) throw new Error(`--progress tidak valid: ${opt.progress}`);
    options.progress = Math.min(1, Math.max(0, v));
  }
  if (opt.volume != null) {
    const v = Number(opt.volume);
    if (Number.isNaN(v)) throw new Error(`--volume tidak valid: ${opt.volume}`);
    options.volume = Math.min(1, Math.max(0, v));
  }
  if (opt.device != null) options.device = opt.device;
  if (opt.subtitle != null) options.subtitle = opt.subtitle;
  if (opt.layout != null) {
    if (!['center', 'top'].includes(opt.layout)) throw new Error(`--layout tidak dikenal: "${opt.layout}" (pilih: center / top)`);
    options.layout = opt.layout;
  }

  let track;
  if (opt.file) {
    track = JSON.parse(fs.readFileSync(opt.file, 'utf8'));
  } else {
    console.log('Mengambil data:', target);
    track = await fetchTrack(target);
  }
  if (!outPath) outPath = path.join(__dirname, `${slugify(track.title)}.png`);

  const result = await renderTrack(track, outPath, options);
  console.log(`rendered: ${result.path}`);
  console.log(`  ${track.title} — ${track.artist}  (${fmtClock((track.durationMs || 0) / 1000)})  explicit=${track.explicit}`);
  console.log(`  waktu: ${result.TRACK.elapsed} / ${result.TRACK.remaining}  progress=${result.TRACK.progress.toFixed(3)}  volume=${result.TRACK.volume}`);
  if (opt.json) {
    console.log(JSON.stringify({ track, palette: result.palette, TRACK: result.TRACK }, null, 2));
  }
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirect) {
  main().catch((err) => {
    console.error('Error:', err.message || err);
    process.exit(1);
  });
}
