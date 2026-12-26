# Privat Rooms — Video Room Project

Aplikasi Next.js untuk ruang video privat 1:1, chat room, background virtual, gesture overlay, dan dashboard developer.

## Fitur

- **Akun**: daftar/login memakai username dan password. Password disimpan dalam bentuk hash scrypt dan tidak ditampilkan di dashboard.
- **Foto profil**: pendaftaran hanya memakai kamera langsung. Tidak ada pilihan galeri.
- **Persetujuan data**: saat daftar, pengguna melihat pemberitahuan bahwa dashboard developer akan menampilkan username, avatar, IP pendaftaran, dan perkiraan area dari IP. Lokasi hanya perkiraan IP, bukan GPS. Tanpa persetujuan, pendaftaran tidak dilanjutkan.
- **Developer dashboard**: `/xx/xxx/xx/developer`. Daftar pengguna, status online, IP dan area, jumlah room aktif, anggota aktif, serta tombol menutup room satu per satu.
- **Room**: maksimal dua anggota, kode undangan, persetujuan masuk, chat bersama, daftar anggota, dan kontrol owner.
- **Inspeksi room**: developer dapat membuka detail anggota dalam mode baca-saja. Developer tidak bergabung diam-diam ke panggilan audio/video dan tidak disembunyikan dari anggota.
- **Background virtual**: blur atau mengganti latar dengan foto/video. Segmentasi berjalan di perangkat pengguna; frame kamera tidak dikirim ke layanan AI untuk efek ini.
- **Gesture overlay**: deteksi lokal dengan MediaPipe sekitar 6–7 kali per detik. ✌️ menampilkan “I LOVE YOU”; 🤟 menampilkan salam perkenalan otomatis dengan username; 🤘 menampilkan balasan salam. Frame tangan tidak diunggah ke server.
- **AI portrait**: mengambil satu frame kamera setelah pengguna menyetujui, lalu mengirim foto itu ke OpenRouter untuk membuat variasi gaya. Hasil bisa dipakai sebagai avatar. Ini bukan pengeditan video secara frame-by-frame.
- **Telegram opsional**: pengiriman foto profil Guest hanya terjadi bila pengguna mencentang persetujuan terpisah lalu menekan Simpan Profil. Pendaftaran tidak otomatis mengirim IP, lokasi, atau foto ke Telegram.

## 1. Install

Gunakan Node.js 20.9 atau lebih baru.

```bash
npm install
cp .env.example .env.local
npm run dev
```

Buka `http://localhost:3000`.

## 2. Supabase

1. Buat project Supabase.
2. Masukkan Project URL, anon key, dan service role key ke environment.
3. Buka SQL Editor Supabase.
4. Jalankan `supabase/schema.sql` terlebih dahulu.
5. Jalankan `supabase/migration-admin.sql` setelahnya. Migration ini membuat tabel room dan kolom metadata online/consent.
6. Aktifkan Supabase Realtime untuk tabel `room_messages`.

Environment Supabase yang diperlukan:

```env
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY
SESSION_SECRET=buat-random-string-minimal-32-karakter
```

Jangan pernah menaruh `SUPABASE_SERVICE_ROLE_KEY` atau `SESSION_SECRET` di variabel `NEXT_PUBLIC_`.

## 3. Developer dashboard

Buat akun developer melalui halaman daftar seperti akun biasa, lalu atur username akun itu di environment server:

```env
DEVELOPER_USERNAME=username_developer_yang_sudah_terdaftar
```

Login ke website menggunakan akun tersebut, lalu buka `/xx/xxx/xx/developer`.

URL itu bukan pengaman. Server memeriksa cookie sesi login yang ditandatangani dan mencocokkan username dengan `DEVELOPER_USERNAME`. IP/lokasi hanya disimpan setelah pengguna menyetujui pemberitahuan pada pendaftaran. Akun lama yang dibuat sebelum kolom metadata tersedia tidak memiliki riwayat IP/lokasi, sehingga dashboard akan menampilkan “Belum terekam” atau “Tidak tersedia”.

Status online dihitung dari heartbeat akun dalam 45 detik terakhir. Anggota room aktif dihitung dari heartbeat room terbaru. Tombol Tutup Ruang menghapus satu room, anggota, dan chat room terkait; tombol Tutup semua room menutup seluruh room yang ada beserta chat-nya.

## 4. OpenRouter AI portrait

Tambahkan environment server berikut di `.env.local` atau Vercel Project Settings:

```env
OPENROUTER_API_KEY=your_openrouter_api_key
OPENROUTER_IMAGE_MODEL=bytedance-seed/seedream-5-0-flash
NEXT_PUBLIC_SITE_URL=https://domain-website-kamu.example
```

`OPENROUTER_API_KEY` wajib server-only. Jangan gunakan `NEXT_PUBLIC_OPENROUTER_API_KEY`.

Di dalam room buka menu `…` → `AI edit foto kamera`. Pengguna harus mencentang persetujuan setiap kali membuka editor. Hanya satu jepretan yang dikirim saat tombol Buat AI Portrait ditekan; bukan live stream. Permintaan dibatasi pada satu kali per 15 detik per akun pada instance server. Biaya model/provider dapat berubah; cek saldo dan harga OpenRouter sebelum digunakan.

## 5. Telegram (opsional)

```env
TELEGRAM_BOT_TOKEN=your_bot_token
TELEGRAM_CHAT_ID=your_destination_chat_id
```

Telegram hanya dipakai untuk checkbox pengiriman foto profil Guest pada pengaturan profil. IP dan area lokasi tidak ikut dikirim. Endpoint memerlukan sesi akun dan memvalidasi tipe/ukuran foto.

## 6. Deploy ke Vercel

1. Push folder project ke GitHub.
2. Import repository di Vercel.
3. Masukkan seluruh environment variable yang diperlukan pada Project Settings → Environment Variables.
4. Jalankan deploy ulang setelah env dan migration Supabase siap.

Kamera, mikrofon, WebRTC, dan screen sharing memerlukan HTTPS. Vercel menyediakan HTTPS untuk domain deployment.

## 7. Catatan teknis dan batasan

- Tes panggilan menggunakan dua perangkat/browser berbeda.
- Kualitas WebRTC tergantung jaringan. TURN server opsional dapat membantu jaringan yang membatasi koneksi peer-to-peer.
- Background virtual dan gesture memakai pemrosesan lokal dan dapat lebih berat pada ponsel kelas bawah. Gesture inference dibatasi sekitar 6–7 FPS; segmentasi background sekitar 15 FPS untuk menjaga beban lebih rendah.
- Generasi gambar OpenRouter tidak cocok untuk memodifikasi setiap frame video secara real-time. Fitur AI disediakan sebagai edit satu foto agar biaya dan latensi tidak membengkak.
- Developer hanya mendapat tampilan inspeksi room. Tidak ada fitur join room tersembunyi atau pemantauan audio/video secara diam-diam.
- Ini starter project, bukan layanan konferensi produksi yang sudah diaudit. Sebelum dibuka untuk umum, tambahkan expiry room, rate limit terdistribusi, abuse reporting, monitoring, dan aturan retensi data yang jelas.
- Konfigurasi reverse proxy harus membersihkan/menetapkan header `X-Forwarded-For` agar alamat IP yang dicatat berasal dari proxy tepercaya.
