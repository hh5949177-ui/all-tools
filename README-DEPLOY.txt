WHYA TOOLS - PERBAIKAN CORS

PERUBAHAN
- Panggilan HD Foto, MP4 to Foto Live, FF Stalker, Music Card MP4 dan pencarian lagu kini melewati Vercel Function di /api/bridge.
- Upload media menggunakan Vercel Blob Client Upload agar file besar tidak melewati batas request body Vercel Function.
- Hasil video dipindahkan ke Vercel Blob dan dikembalikan sebagai URL untuk preview serta download.
- Tools lain, Fake FF Squad 4 dan Fake FF Squad 5 · Lima tetap disertakan.

PENTING: SETUP VERCEL BLOB WAJIB
1. Buka project WHYA Tools di dashboard Vercel.
2. Masuk ke tab Storage.
3. Pilih Create Database / Create Store, lalu pilih Blob.
4. Buat Blob Store dengan akses Public dan hubungkan ke project WHYA Tools.
5. Pastikan environment variable BLOB_READ_WRITE_TOKEN otomatis tersedia di project.
6. Deploy ulang project setelah Blob Store terhubung.

DEPLOY
- Upload isi folder project ini ke root repository GitHub.
- Pastikan folder api/ ikut terunggah.
- Pastikan package.json ikut terunggah agar Vercel memasang @vercel/blob.
- Gunakan Node.js 20 atau lebih baru.

CATATAN
- Batas upload yang dikonfigurasi: 100 MB.
- Batas durasi video input di UI: 20 menit.
- Durasi pemrosesan tetap bergantung pada respons API Nexa dan batas waktu Function pada paket Vercel.
- File yang disimpan di Blob Store Public dapat diakses siapa pun yang memiliki URL. Jangan unggah media pribadi/sensitif.
- API Nexa dan pencarian lagu memerlukan koneksi internet dan dapat mengalami rate limit atau gangguan dari penyedia.
