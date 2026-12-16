WHYA TOOLS - CLOUDFLARE WORKER PROXY (TANPA DATABASE)

PERUBAHAN
- Tidak menggunakan Firebase, Supabase, Vercel Blob, atau database.
- Request HD Foto, MP4 to Foto Live, FF Stalker, pencarian lagu, dan Music Card MP4 diarahkan melalui Cloudflare Worker:
  https://imghd.hh5949177.workers.dev/?url=<URL_TARGET>
- Music Card MP4 menerima hasil video langsung sebagai Blob sementara di browser, atau URL video dari respons JSON.
- Upload media untuk HD Foto dan MP4 to Foto Live juga dicoba melalui Worker ke endpoint uploader yang sudah ada di project.
- Fitur lain dan aset Fake FF Squad 4/5 tetap dipertahankan.

PENTING TENTANG WORKER
Kode frontend mengasumsikan Worker menerima parameter query `url` dan meneruskan request ke URL target, termasuk method/body untuk upload multipart, serta mengembalikan header Content-Type dan mengizinkan CORS dari domain website.
Jika Worker milikmu memakai nama parameter selain `url`, atau hanya mendukung gambar/GET, endpoint Worker perlu disesuaikan. Saya tidak dapat menguji koneksi Worker secara langsung dari lingkungan ini.

DEPLOY
- Upload isi folder ini ke root repository GitHub/Vercel.
- Tidak perlu membuat database, Blob Store, atau environment variable penyimpanan.
- Deploy ulang setelah upload.

CATATAN
- Video hasil yang diterima sebagai Blob hanya tersedia sementara di tab browser. Simpan/download sebelum menutup atau me-refresh halaman.
- Batas input UI yang sudah ada tetap dipertahankan; ukuran file dan waktu proses juga bergantung pada API uploader, Worker, API Nexa, browser, dan batas layanan hosting.
