# ShakeSend

Local-first peer-to-peer wireless file sharing between **Android** and **Windows** devices.

**Open. Connect. Select. Send.** — or **Select. Shake. Send.**

## Core Architecture

- **Single Responsive PWA**: Built with React, TypeScript, Vite, Tailwind CSS v4, and `vite-plugin-pwa`. Installable on both Android (Chrome/Edge) and Windows (Chrome/Edge) from one codebase.
- **Direct Peer-to-Peer File Transfer**: Files stream directly between devices over encrypted **WebRTC DataChannels** (`64 KB` chunks with `bufferedAmount` backpressure and incremental **SHA-256** verification). File bytes never touch cloud storage or Vercel.
- **Dual Pairing Modes**:
  1. **QR Code, 6-Character Code, & Nearby Discovery** via minimal WebSocket signaling (`/ws/signaling`, capped at 64 KB metadata frames only, with short-lived 10-minute pairing tokens).
  2. **Serverless Offline SDP Exchange** for 100% offline mobile-hotspot or local Wi-Fi pairing without any signaling server.
- **Shake-to-Send & Customizable Gestures**: Gravity-compensated `DeviceMotionEvent` accelerometer filtering with peak counting, sensitivity control, cooldown, haptic vibration, and configurable single/double shake actions.
- **Security & Privacy**: Explicit incoming transfer approval for unknown devices, revocable Trusted Devices list with separate auto-accept control, filename path-traversal sanitization, and local IndexedDB storage for preferences, trusted peers, and transfer history.
- **Themes**: Dark (primary), Light, and System Default with automatic OS appearance tracking.

## Scripts

- `npm run dev` — Start Express + WebSocket signaling + Vite dev server on port `3000`
- `npm run build` — Build production PWA bundle and Service Worker into `dist/`
- `npm start` — Run production server (`node server.ts`)
- `npm run lint` — TypeScript verification (`tsc --noEmit`)
