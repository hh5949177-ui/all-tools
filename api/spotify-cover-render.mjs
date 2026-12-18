import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fetchTrack, renderTrack, resolveVariant } from './spotify-cover.mjs';

export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ ok: false, message: 'Gunakan POST.' });
  let tmp = '';
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const url = String(body.url || '').trim();
    if (!url) return res.status(400).json({ ok: false, message: 'Pilih lagu Spotify terlebih dahulu.' });
    if (!/^https?:\/\/open\.spotify\.com\//i.test(url) && !/^spotify:track:/i.test(url) && !/^[A-Za-z0-9]{22}$/.test(url)) {
      return res.status(400).json({ ok: false, message: 'Masukkan link Spotify track yang valid.' });
    }
    const variant = resolveVariant(body.variant || 'v2');
    if (!variant) return res.status(400).json({ ok: false, message: 'Template harus v1 atau v2.' });
    const track = await fetchTrack(url);
    tmp = path.join(os.tmpdir(), `whya-cover-${randomUUID()}.png`);
    await renderTrack(track, tmp, {
      variant, progress: Math.max(0, Math.min(1, Number(body.progress ?? 0.5))),
      volume: Math.max(0, Math.min(1, Number(body.volume ?? 0.43))),
      device: String(body.device || 'iPhone').slice(0, 30),
      paused: !!body.paused, layout: body.layout === 'top' ? 'top' : 'center',
      quietFonts: true
    });
    const image = fs.readFileSync(tmp);
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Content-Disposition', `attachment; filename="${track.title.replace(/[^a-z0-9_-]/gi, '_').slice(0,50) || 'spotify-cover'}.png"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(image);
  } catch (err) {
    return res.status(500).json({ ok: false, message: err?.message || 'Gagal membuat Spotify Cover.' });
  } finally {
    if (tmp) { try { fs.unlinkSync(tmp); } catch {} }
  }
}
