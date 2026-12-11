# CampusRadius Build & Android Export Instructions

This project is a full-stack nearby campus discovery PWA built with React, Vite, Express, and Socket.IO, and configured with **Capacitor** for building a native Android APK locally in Android Studio.

## 1. Build an Android APK Locally with Capacitor & Android Studio

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Point the Android WebView to your deployed backend server:**
   Create a `.env` file (or pass `VITE_API_URL` inline) with the public HTTPS URL of your running CampusRadius Node/Express server:
   ```bash
   VITE_API_URL=https://your-campusradius-backend.run.app
   ```
   - All REST API calls (`https://.../api/...`), Socket.IO real-time connections, and shareable QR invite links automatically derive from `VITE_API_URL`.
   - For local Android Emulator testing against a backend running on your machine (`http://10.0.2.2:3000`), set `VITE_API_URL=http://10.0.2.2:3000` and `CAPACITOR_ALLOW_CLEARTEXT=true` before syncing.
3. **Generate the Android project (first time only):**
   ```bash
   npm run build
   npm run cap:add:android
   ```
4. **Build the web bundle & sync into Android:**
   ```bash
   npm run cap:sync
   ```
   *(Or run `npm run build && npx cap sync android && npm run cap:permissions` directly.)*
5. **Open in Android Studio & build the APK:**
   ```bash
   npm run cap:android
   ```
   In Android Studio, wait for Gradle sync to finish, then choose **Build → Build Bundle(s) / APK(s) → Build APK(s)** (or **Generate Signed Bundle / APK** for a release APK).

## 2. Android WebView Permissions (Configured Automatically)

Running `npm run cap:add:android`, `npm run cap:sync`, or `npm run cap:permissions` automatically injects the required permissions and optional hardware features into `android/app/src/main/AndroidManifest.xml`:

- **Geolocation (`ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, optional `hardware.location.gps`)**:
  Capacitor serves the bundled app over `https://localhost` (`server.androidScheme: "https"` in `capacitor.config.ts`), which keeps `navigator.geolocation` in a secure context inside Android WebView and prompts the user at runtime.
- **Camera & Media Uploads (`CAMERA`, `READ_MEDIA_IMAGES`, `READ_MEDIA_VIDEO`, `READ_EXTERNAL_STORAGE` for Android ≤ 12, optional `hardware.camera`)**:
  Capacitor's `BridgeWebChromeClient` handles `<input type="file" accept="image/*">` and video uploads for Campus Photos, Reels, and chat attachments via Android's native camera and media chooser.
- **QR Invite Sharing (`?hi=<token>` links)**:
  QR codes are rendered locally via canvas/data URLs (no extra permission needed). When `VITE_API_URL` is configured, QR links generated inside the Android APK automatically point to your deployed HTTPS domain instead of `https://localhost` so other phones can scan and chat immediately without installing the app.
- **Nearby Devices Bluetooth & Alerts (`BLUETOOTH_SCAN`, `BLUETOOTH_CONNECT`, `POST_NOTIFICATIONS`)**:
  Included for Android 12+/13+ notification and nearby-device compatibility.
- **Backend CORS**:
  `server.ts` allows Capacitor origins (`https://localhost`, `capacitor://localhost`, `ionic://localhost`) and any custom origins listed in `ALLOWED_ORIGINS` (comma-separated).

## 3. Backend Setup (MongoDB Atlas)

The backend runs in zero-config in-memory preview mode by default, or persists to MongoDB Atlas when `MONGODB_URI` is set:

1. Create a free cluster at [mongodb.com](https://www.mongodb.com/cloud/atlas) and copy your connection string.
2. Add `MONGODB_URI` to your server environment (`.env` locally, or environment secrets in production).
3. Whitelist your server's outbound IP (or `0.0.0.0/0` for serverless Cloud Run) under MongoDB Atlas **Network Access**.

## 4. Privacy Safeguards
- **Opt-in Presence:** Users are only discoverable while the app is open and **Visible nearby** is enabled.
- **Mutual Radius:** Nearby queries enforce both users' chosen discovery radius.
- **No Location History:** Only live session coordinates are held in memory; no historical location log is kept.
