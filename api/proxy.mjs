const ALLOWED_HOSTS = new Set([
  'api.nexadev.my.id',
  'itunes.apple.com'
]);
export const config = { maxDuration: 60 };
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Accept');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (!['GET', 'POST'].includes(req.method)) return res.status(405).json({ ok: false, message: 'Metode tidak didukung.' });
  let target;
  try { target = new URL(String(req.query?.url || '')); }
  catch { return res.status(400).json({ ok: false, message: 'URL tujuan tidak valid.' }); }
  if (target.protocol !== 'https:' || !ALLOWED_HOSTS.has(target.hostname)) {
    return res.status(403).json({ ok: false, message: 'Host tujuan tidak diizinkan.' });
  }
  try {
    const headers = { 'accept': String(req.headers.accept || '*/*') };
    if (req.method === 'POST') headers['content-type'] = req.headers['content-type'] || 'application/json';
    const init = { method: req.method, headers, redirect: 'follow' };
    if (req.method === 'POST') {
      let body = req.body;
      if (body && typeof body === 'object' && !Buffer.isBuffer(body)) body = JSON.stringify(body);
      init.body = body;
    }
    const upstream = await fetch(target, init);
    res.status(upstream.status);
    const contentType = upstream.headers.get('content-type');
    if (contentType) res.setHeader('Content-Type', contentType);
    const disposition = upstream.headers.get('content-disposition');
    if (disposition) res.setHeader('Content-Disposition', disposition);
    const cache = upstream.headers.get('cache-control');
    if (cache) res.setHeader('Cache-Control', cache);
    const data = Buffer.from(await upstream.arrayBuffer());
    return res.send(data);
  } catch (error) {
    return res.status(502).json({ ok: false, message: 'Proxy gagal menghubungi server tujuan.', detail: error?.message || String(error) });
  }
}
