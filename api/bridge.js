const { put } = require('@vercel/blob');

const NEXA = 'https://api.nexadev.my.id';
const ITUNES = 'https://itunes.apple.com/search';
const MAX_WAIT = 240000;

function json(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}
function findImageUrl(value, depth = 0) {
  if (depth > 6 || value == null) return '';
  if (typeof value === 'string') return /^https:\/\//i.test(value) ? value : '';
  if (Array.isArray(value)) { for (const item of value) { const found = findImageUrl(item, depth + 1); if (found) return found; } return ''; }
  if (typeof value === 'object') {
    for (const key of ['hd','hdImage','upscaled','output','result','imageUrl','image_url','url','image','img','src','data']) { if (key in value) { const found = findImageUrl(value[key], depth + 1); if (found) return found; } }
    for (const item of Object.values(value)) { const found = findImageUrl(item, depth + 1); if (found) return found; }
  }
  return '';
}
function safeBlobUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && (u.hostname.endsWith('.public.blob.vercel-storage.com') || u.hostname.endsWith('.blob.vercel-storage.com'));
  } catch { return false; }
}
async function fetchUpstream(url) {
  return fetch(url, {
    headers: { 'User-Agent': 'WhyaTools/1.0', 'Accept': '*/*' },
    signal: AbortSignal.timeout(MAX_WAIT),
    redirect: 'follow'
  });
}
module.exports = async function handler(req, res) {
  if (req.method !== 'GET') return json(res, 405, { success: false, message: 'Method tidak diizinkan' });
  const action = String(req.query.action || '');
  try {
    let url;
    if (action === 'ff') {
      const id = String(req.query.id || '');
      if (!/^\d{5,24}$/.test(id)) return json(res, 400, { success: false, message: 'ID Free Fire tidak valid' });
      url = `${NEXA}/api/ff?id=${encodeURIComponent(id)}`;
    } else if (action === 'hd') {
      const image = String(req.query.image || '');
      if (!safeBlobUrl(image)) return json(res, 400, { success: false, message: 'URL foto upload tidak valid' });
      url = `${NEXA}/tools/hd/?image=${encodeURIComponent(image)}`;
    } else if (action === 'live') {
      const media = String(req.query.url || '');
      if (!safeBlobUrl(media)) return json(res, 400, { success: false, message: 'URL video upload tidak valid' });
      url = `${NEXA}/api/fotolive/?url=${encodeURIComponent(media)}`;
    } else if (action === 'musiccard') {
      const lagu = String(req.query.lagu || '').trim().slice(0, 180);
      const artis = String(req.query.artis || '').trim().slice(0, 120);
      if (!lagu || !artis) return json(res, 400, { success: false, message: 'Judul lagu dan artis wajib diisi' });
      url = `${NEXA}/api/musiccard/?lagu=${encodeURIComponent(lagu)}&artis=${encodeURIComponent(artis)}`;
    } else if (action === 'music-search') {
      const q = String(req.query.q || '').trim().slice(0, 120);
      if (!q) return json(res, 400, { success: false, message: 'Masukkan judul lagu' });
      url = `${ITUNES}?term=${encodeURIComponent(q)}&entity=song&limit=20`;
    } else {
      return json(res, 400, { success: false, message: 'Aksi API tidak dikenal' });
    }

    const upstream = await fetchUpstream(url);
    const type = upstream.headers.get('content-type') || 'application/octet-stream';
    if (!upstream.ok) {
      const text = await upstream.text();
      let data;
      try { data = JSON.parse(text); } catch { data = { message: text.slice(0, 500) || `Upstream HTTP ${upstream.status}` }; }
      return json(res, upstream.status, { success: false, message: data.message || data.error || data.msg || `API Nexa HTTP ${upstream.status}`, detail: data });
    }

    if (action === 'ff' || action === 'hd' || action === 'music-search') {
      const text = await upstream.text();
      let data;
      try { data = JSON.parse(text); } catch { return json(res, 502, { success: false, message: 'API mengembalikan JSON yang tidak valid' }); }
      if (action === 'hd') {
        if (!process.env.BLOB_READ_WRITE_TOKEN) return json(res, 503, { success: false, message: 'Vercel Blob belum terhubung. Buat Blob Store dan hubungkan ke project.' });
        const imageUrl = findImageUrl(data);
        if (imageUrl) {
          const imageResponse = await fetch(imageUrl, { signal: AbortSignal.timeout(MAX_WAIT), headers: { 'User-Agent': 'WhyaTools/1.0' } });
          if (!imageResponse.ok) return json(res, 502, { success: false, message: 'Gagal mengambil hasil foto HD dari server pemroses.' });
          const imageType = imageResponse.headers.get('content-type') || 'image/jpeg';
          const ext = /png/i.test(imageType) ? 'png' : /webp/i.test(imageType) ? 'webp' : 'jpg';
          const blob = await put(`generated/${Date.now()}-whya-hd-foto.${ext}`, imageResponse.body, { access: 'public', addRandomSuffix: true, contentType: imageType });
          data = { ...data, hd: blob.url, downloadUrl: blob.downloadUrl };
        }
      }
      return json(res, 200, data);
    }

    if (/json|text\//i.test(type)) {
      const text = await upstream.text();
      let data;
      try { data = JSON.parse(text); } catch { data = { message: text.slice(0, 500) }; }
      return json(res, 502, { success: false, message: data.message || data.error || 'API tidak mengembalikan file MP4', detail: data });
    }

    if (!process.env.BLOB_READ_WRITE_TOKEN) {
      return json(res, 503, { success: false, message: 'Vercel Blob belum terhubung. Buat Blob Store dan hubungkan ke project.' });
    }
    const filename = action === 'live' ? 'whya-foto-live.mp4' : 'whya-music-card.mp4';
    const blob = await put(`generated/${Date.now()}-${filename}`, upstream.body, {
      access: 'public',
      addRandomSuffix: true,
      contentType: type.startsWith('video/') ? type : 'video/mp4',
      multipart: true
    });
    return json(res, 200, { success: true, url: blob.url, downloadUrl: blob.downloadUrl, filename });
  } catch (error) {
    console.error('WHYA API bridge error:', error);
    const timedOut = error.name === 'TimeoutError' || error.name === 'AbortError';
    return json(res, timedOut ? 504 : 502, {
      success: false,
      message: timedOut ? 'Proses API terlalu lama. Silakan coba lagi.' : (error.message || 'Gagal menghubungi API eksternal')
    });
  }
};
