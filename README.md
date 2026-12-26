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
4. The app uses Realtime Broadcast channels for signaling and chat.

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


## Guest profile
- Guest can set a display name and capture their own profile avatar using the front camera after explicitly granting browser permission.
- The guest sees a preview before saving. The profile is stored in that browser's localStorage for this starter build.
- Sending the avatar and display name to Telegram is a separate opt-in checkbox. It is sent only when the guest presses “Simpan Profil”.
- This starter does not provide cross-device profile retrieval. For shared profiles across devices, add a Supabase table and private Storage bucket with access policies before production.
