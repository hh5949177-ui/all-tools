WHYA TOOLS — CLOUDFLARE PROXY + SPOTIFY COVER (TANPA DATABASE)

PERUBAHAN
- Tidak menggunakan Firebase, Supabase, database, atau Vercel Blob.
- Request media tetap mencoba Cloudflare Worker terlebih dahulu, lalu fallback ke corsproxy.io dan AllOrigins.
- Music Card MP4 tetap menghasilkan preview/download sementara di browser.
- Ditambahkan tool Spotify Cover dari scraper spotify-cover.js: dua template (v1/v2), progress, volume, device, paused, preview, dan download PNG.
- Scraper berjalan di serverless Node melalui endpoint /api/spotify-cover-render dan memakai @napi-rs/canvas.
- Font dan cache gambar disimpan sementara di /tmp; tidak ada database/penyimpanan permanen.

DEPLOY
1. Upload seluruh isi folder project ke root repository Vercel.
2. Pastikan project memakai Node.js 20 atau lebih baru.
3. Jalankan install dependency dari package.json (Vercel otomatis menjalankannya).
4. Deploy ulang. Tidak perlu mengisi environment variable atau membuat database.

CATATAN PROXY
Cloudflare Worker digunakan sebagai proxy utama dengan format ?url=<URL_TARGET>. Jika Worker gagal, frontend mencoba corsproxy.io lalu AllOrigins. Proxy publik pihak ketiga dapat membatasi request, ukuran respons, atau waktu proses; hasilnya bergantung pada kebijakan masing-masing layanan. Untuk upload multipart dan respons video besar, Worker tetap harus mendukung penerusan method/body dan header Content-Type.

CATATAN SPOTIFY COVER
Tool ini membuat gambar PNG, bukan MP4. Link yang didukung adalah Spotify track URL/URI/ID. Render membutuhkan akses server ke halaman embed Spotify dan CDN font. Function disetel maxDuration 60 detik; batas aktual mengikuti paket Vercel. Jika font CDN/Spotify sedang membatasi request, proses akan menampilkan pesan error.

CATATAN FILE
Video MP4 yang dipulangkan sebagai Blob hanya ada sementara di tab browser. Unduh sebelum menutup atau me-refresh halaman.

PERBAIKAN FAILED TO FETCH (18-12-2026)
- Endpoint lokal seperti /api/spotify-cover-search sekarang dipanggil langsung pada origin website, bukan dibungkus sebagai URL proxy eksternal.
- Request ke api.nexadev.my.id dan iTunes Search dapat memakai endpoint server-side /api/proxy untuk menghindari CORS browser.
- Proxy server-side hanya mengizinkan HTTPS ke host api.nexadev.my.id dan itunes.apple.com; tidak menjadi open proxy.
- Request GET masih memiliki fallback Cloudflare Worker dan proxy publik. Request POST tidak dikirim ke proxy publik yang umumnya tidak mendukung body.
- Upload file tetap memakai Cloudflare Worker dan membutuhkan Worker yang meneruskan POST multipart/form-data beserta CORS. Untuk file besar, jangan mengandalkan proxy publik.
- Setelah mengganti file di GitHub, lakukan redeploy Vercel dan tes ulang. Jika API asal sedang down/berubah, proxy tidak dapat memperbaikinya sendiri.
