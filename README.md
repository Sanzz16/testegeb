# Sanzxmzz Private Video Rooms

Next.js guest-only private 1:1 video room starter with Supabase Realtime signaling, WebRTC video/audio, room chat, and an **optional, explicit** Telegram share form.

## Important privacy behavior
- No automatic GPS collection, selfie capture, camera snapshot, screen capture, or recording.
- The optional Telegram form detects approximate city/region/country from the visitor IP when opened. IP geolocation can be inaccurate and is not GPS.
- Camera access starts only after the visitor presses the camera-permission button. A still photo is captured only after they press “Ambil Foto”.
- The guest sees the approximate area and photo preview, checks consent, then presses the final Send button. They can skip the form.
- Raw IP, GPS coordinates, live camera video, and call recordings are not sent by this feature.
- Do not capture or send another person's photo or personal data without their informed permission.
- Telegram is an external service. Only share data when the person understands who receives it and why.
- The Telegram Bot Token and Chat ID are server-only environment variables. Never prefix them with `NEXT_PUBLIC_`.

## 1. Install
```bash
npm install
cp .env.example .env.local
npm run dev
```
Open http://localhost:3000.

## 2. Configure Supabase
1. Create a Supabase project.
2. Copy Project URL and anon/public key into `.env.local`.
3. Enable Realtime for your project.
4. Open the SQL editor and run `supabase/setup.sql` once — this creates the `room_messages` table that chat now reads/writes, with Row Level Security policies and Realtime enabled for it.
5. The app uses Realtime Broadcast channels for WebRTC signaling and Realtime Postgres Changes (on `room_messages`) for chat.

Add these to `.env.local`:
```env
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
```

## 3. Configure Telegram (optional)
1. Create a bot using Telegram's official BotFather.
2. Start a chat with the bot, or add it to the destination group.
3. Obtain the destination chat ID using your own Telegram admin setup.
4. Set server environment variables:
```env
TELEGRAM_BOT_TOKEN=your_bot_token
TELEGRAM_CHAT_ID=your_destination_chat_id
```
The API route `app/api/telegram/route.ts` sends the captured still photo (if any) and consented approximate IP area to Telegram. The route validates image type and size (max 5 MB). The token is not sent to the browser. The IP lookup route is `app/api/location/route.ts`; it returns coarse location only and does not return the raw IP to the client.

## 4. Deploy to Vercel
1. Push this folder to GitHub.
2. Import the repository in Vercel.
3. Add the same environment variables in Project Settings → Environment Variables.
4. Deploy. Camera, microphone and screen sharing require HTTPS (Vercel provides it).

## 5. VPS
Use Node.js 20.9+:
```bash
npm install
npm run build
npm run start
```
Run behind a reverse proxy with HTTPS and configure the environment variables in the server process.

## 6. Optional TURN
STUN alone may fail on some networks. Add a TURN provider's values:
```env
NEXT_PUBLIC_TURN_URL=turn:your-turn-host:3478
NEXT_PUBLIC_TURN_USERNAME=...
NEXT_PUBLIC_TURN_CREDENTIAL=...
```
TURN credentials placed in `NEXT_PUBLIC_` variables are visible to visitors. Use short-lived credentials from a server endpoint for production.

## Limitations before production
- This is a starter, not a hardened conferencing service.
- Supabase Broadcast signaling is not a complete room authorization system; room codes are not access control.
- Add rate limits, room expiry, membership authorization, abuse reporting, and TURN credential issuing before public use.
- WebRTC connection behavior varies by browser and network. Test with two separate devices.
- Telegram form is optional and independent from joining a room.


## What changed in this update
- **Chat is no longer browser-only.** It's now stored in a Supabase table (`room_messages`) and pushed to both guests in real time, so a refresh or a late join still shows the full history instead of only whatever the current tab happened to receive. Run `supabase/setup.sql` once in your project's SQL editor before using chat.
- **"Gagal terus" IP lookup fixed.** `/api/location` now tries three IP-geolocation providers in order (ipapi.co → ipwho.is → ip-api.com) instead of failing the whole feature when one of them is rate-limited or down.
- **Telegram now has a "Lihat area di Maps" button** under the photo/message, linking straight to the approximate IP-based center point on Google Maps. Still IP-based, not GPS — same privacy posture as before, just easier to check at a glance.
- **Fixed the flaky connect.** The old signaling always made both sides send an offer at the same time, which could collide and silently leave the call stuck on "menunggu peserta" even though both people had joined. It now uses the standard WebRTC *perfect negotiation* pattern (one polite, one not) plus a pending-ICE-candidate queue, so a cold connect is reliable.
- **Screen share actually shows your own screen now.** Previously the remote side received your screen, but your own preview kept showing your camera — it looked broken even though it technically worked. Your tile now mirrors what you're sending, your screen-share stream is properly stopped when you turn sharing off (it used to keep running invisibly), and a small camera bubble stays visible while you share so the other person can still see your face.
- **Call layout is now WhatsApp/Meet-style**: the other person fills the screen, you're a small tappable bubble in the corner (tap to swap), and there's a dedicated fullscreen button plus tap-to-fullscreen on the stage.
- **Camera mirroring fixed**: your own preview (room, profile photo, and the quick consent photo) is mirrored like a real mirror, the way every other call app does it; the saved photos themselves are not flipped.
- **Data saver mode**: a toggle in the "…" menu drops resolution/frame rate and caps the outgoing bitrate for weak connections.
- **Real-time virtual background**: in the "…" menu you can blur your background or swap in your own photo/video, processed live on your device with on-device segmentation (`@mediapipe/tasks-vision`). This needs a reasonably capable phone/laptop to stay smooth, and it quietly turns itself off if the device can't run it.
- **Invite links now actually prefill the room code** (`?room=CODE` from "Salin undangan" previously did nothing on open).
- **Visual refresh**: an iOS-style "liquid glass" look (deeper blur/saturation, specular highlight on glass panels, spring-based motion, safe-area aware for notches) across the whole app. All icons are SVG (via `lucide-react`), so nothing here is raster/bitmap.

A note on the two Shopify skills that were mentioned: this project is a Next.js/React app, not a Shopify theme, so `.liquid` template skills don't apply here — there's no Liquid templating layer to use them on. The "liquid glass" *visual style* has been applied directly in `app/globals.css` and the component markup instead.

## Guest profile
- Guest can set a display name and capture their own profile avatar using the front camera after explicitly granting browser permission.
- The guest sees a preview before saving. The profile is stored in that browser's localStorage for this starter build.
- Sending the avatar and display name to Telegram is a separate opt-in checkbox. It is sent only when the guest presses “Simpan Profil”.
- This starter does not provide cross-device profile retrieval. For shared profiles across devices, add a Supabase table and private Storage bucket with access policies before production.


## Akun, anggota, dan menu (update terbaru)
1. Jalankan ulang bagian `app_users` di `supabase/setup.sql` pada SQL editor.
2. Tambahkan env server: `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SECRET`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, lalu redeploy.

- Membuat/gabung ruang sekarang wajib punya akun (pembatasan di tampilan; signaling ruang masih memakai anon key).
- Saat daftar, setelah persetujuan dicentang: foto profil, username, IP, merek/model HP, dan lokasi GPS (sekali, jika diizinkan) dikirim ke Telegram admin. Ini menggantikan catatan "tidak ada GPS otomatis" di atas untuk alur pendaftaran.
- Di jaringan seluler, video bisa gagal tersambung tanpa server TURN.

## Admin ruang
- Jalankan `supabase/setup.sql` sekali. Ruang lama perlu dibuat ulang.
- Pembuat ruang adalah admin: persetujuan masuk, watermark ruang pribadi, kick / kick senyap, hapus pesan.
- Watermark tidak memblokir screenshot atau rekaman; web tidak punya kemampuan itu.


## Update v4 — developer panel, AI Edit, hidden gestures
Run **`supabase/setup.sql`** once in the SQL editor, then add these server environment variables and redeploy:
```env
DEVELOPER_USERNAME=...
DEVELOPER_PASSWORD=...
OPENROUTER_API_KEY=...
OPENROUTER_IMAGE_MODEL=google/gemini-2.5-flash-image
```

- **Developer panel at `/xx/xxx/xx/developer`** (very private path; `/developer` redirects there). Login with `DEVELOPER_USERNAME` / `DEVELOPER_PASSWORD`. It shows every registered user (avatar + username only — passwords are hashes and are never sent to the browser), who is online right now, IP address, device, IP area and live GPS coordinates, plus every room with its members. From here the developer can **join any room silently** (invisible in member lists), **close one room**, or **close all rooms**. Telegram notifications on registration are unchanged (name, IP, device, GPS, photo — still no password).
- **Online presence.** While logged in, the app heartbeats to `/api/presence` every 20 seconds with the real IP (server lookup, cached), device, current page and the latest GPS fix (continuous watch; refreshed on movement). Guests are never tracked. The developer panel shows users as offline after ~45 s without a heartbeat.
- **Profile photo is camera-only.** The gallery picker was removed from registration; the avatar is captured live from the front camera.
- **"Kontrol Data" removed.** The standalone consent/share modal and its strip are gone (registration consent + Telegram notifications remain, as before).
- **Virtual background fixed.** The MediaPipe mask is now scaled to frame size before compositing, the person is drawn over a cover-cropped photo/video background, and background videos actually play — previously the person appeared as a cut-out/blocky image and video backgrounds rendered black.
- **AI Edit (OpenRouter).** In the "…" menu → "AI Edit". Pick a style preset or type your own prompt; the current camera frame is edited server-side via OpenRouter (`OPENROUTER_API_KEY`, `OPENROUTER_IMAGE_MODEL` — users never enter a key) and shown on the call stage. "Mode live" re-edits every ~6 seconds. A per-user rate limit protects the balance.
- **Hidden hand gestures.** On-device HandLandmarker detection (no video leaves the phone): ✌️ peace shows a cinematic **I LOVE YOU** card, 🤟 love-you shows **HALO! Perkenalkan nama saya: <username> — Salam kenal**, and 🤘 horns replies **SALAM KENAL JUGA! Nama saya: <username> — Senang berkenalan dengan Anda**. Cards auto-dismiss and can be tapped away.

## v5 — yang baru

1. **Panel developer 4 halaman** di `/xx/xxx/xx/developer` dengan navbar: **Home** (ringkasan + user online + ruang aktif), **User** (cari + filter Semua/Online/Offline/Baru/Banned + aksi ban), **Room** (daftar ruang, tutup satu/semua, join senyap), **Log** (aktivitas: login, daftar, ban/unban, tutup ruang, join senyap, AI Edit).
2. **Join senyap langsung dari panel**: tombol “Join senyap” di halaman Room membuat akun developer otomatis, menandainya sebagai anggota senyap (`is_silent`), lalu menonton ruang **di halaman yang sama** — tanpa kamera/mikrofon, tanpa pindah ke beranda, dan tidak terlihat di daftar anggota peserta.
3. **Ban akun berdurasi**: Permanen, 30 hari, 3 hari, 1 hari, 1 jam, atau Custom (menit/jam/hari) + alasan opsional. User yang dibanned langsung dikeluarkan dari ruang dan tidak bisa daftar/masuk selama masa ban; developer bisa membuka ban kapan saja dari halaman User.
4. **Halaman daftar/masuk yang jelas**: toggle besar Daftar/Masuk, langkah bernomor (1 akun, 2 foto kamera langsung, 3 persetujuan), cek username langsung, indikator kekuatan password, dan pesan ban yang mudah dimengerti.
5. **Liquid glass asli tapi ringan**: blur dikecilkan (16px desktop / 10px HP), tanpa `mix-blend-mode` berat dan tanpa animasi layout — tetap kaca, tetap mulus 60 fps di HP kentang.
6. **AI Edit diperbaiki**: sekarang memakai OpenRouter Image API resmi (`POST /api/v1/images` dengan `input_references`), bukan `/chat/completions` yang menyebabkan error *"No endpoints found that support the requested output modalities: image, text"*. Model default `google/gemini-3.1-flash-lite-image` (termurah) dengan fallback otomatis.

### Langkah upgrade v4 → v5
1. Jalankan **`supabase/setup.sql`** di SQL Editor (setelah setup.sql).
2. Di environment server, pastikan `OPENROUTER_IMAGE_MODEL=google/gemini-3.1-flash-lite-image`.
3. Redeploy. Panel developer lama otomatis menjadi 4 halaman; tombol join senyap lama yang membuka tab baru diganti join senyap inline.

## v6 — yang baru

1. **Flip kamera depan/belakang**: tombol SwitchCamera di controlbar. Mengambil track kamera lawan (`facingMode: "environment"`), menukarnya ke peer connection yang sedang live tanpa putus panggilan, dan menghentikan track lama. Badge “Kamera belakang” muncul di stage. Watcher senyap tidak punya kamera, jadi tombolnya disembunyikan untuk mereka.
2. **Mode senyap khusus developer (diperbaiki)**: user biasa **tidak bisa** join senyap dari beranda — parameter `?silent=1` diabaikan, join dari home selalu terlihat. Mode senyap hanya bisa lewat panel developer (cookie developer + endpoint `silentJoin`), dan server menolak `silent: true` tanpa sesi developer.
3. **Suara join/leave ala Discord**: chime dua nada (naik saat masuk, turun saat keluar) via WebAudio — tanpa file audio. Hanya untuk peserta yang terlihat; diri sendiri dan watcher senyap tidak memicu suara, dan sinkronisasi pertama hanya jadi baseline.
4. **Riwayat ruang di home user**: panel “Riwayat ruang saya” menampilkan kode ruang, siapa saja peserta lain, waktu masuk, dan durasi. Ketuk baris untuk mengisi ulang kodenya. Riwayat dicatat server-side di tabel `room_visits` (setup.sql) — watch senyap developer tidak pernah tercatat.

### Langkah upgrade v5 → v6
1. Jalankan **`supabase/setup.sql`** di SQL Editor (setelah setup.sql).
2. Redeploy. Tanpa setup.sql, fitur flip kamera + suara tetap jalan, tetapi riwayat tidak tercatat dan panel riwayat tetap kosong.
