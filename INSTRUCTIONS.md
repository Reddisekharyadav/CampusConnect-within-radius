# CampusRadius — Multi-OS Mobile Download & Build Guide

CampusRadius works on **every phone OS** (Android, iPhone/iPad, HarmonyOS, and desktop browsers):
- **Android phones**: Install directly as a Progressive Web App (PWA) OR download the universal Capacitor Android APK.
- **iPhone & iPad (iOS / iPadOS)**: Install directly onto the Home Screen via Safari (**Share → Add to Home Screen**), or build a native iOS app via Capacitor + Xcode.
- **Any other phone or laptop**: Open the web link or scan the QR code in the in-app **Get App** modal—no app store required.

---

## 1. Automated Android APK Builds (GitHub Actions)

Every push to `main` / `master` (or manual **Actions → Build Android Debug APK → Run workflow**) builds a universal debug APK (`CampusRadius-debug-apk`) compatible with all Android phones:

1. In your GitHub repository, open **Settings → Secrets and variables → Actions → Variables** and optionally add:
   - `VITE_API_URL`: Your deployed HTTPS backend URL (e.g. `https://your-campusradius-backend.run.app`).
   - `VITE_ANDROID_APK_URL`: Optional direct download link (for example, a GitHub Release `.apk` URL) to display a 1-tap **Download Android APK** button inside the web app's **Get App** dialog.
2. Open the **Actions** tab, select the latest **Build Android Debug APK** run, and download the **`CampusRadius-debug-apk`** artifact.
3. Transfer `app-debug.apk` to any Android phone and open it to install (enable **Install unknown apps** if prompted by Android).

---

## 2. Build an Android APK Locally (Capacitor + Android Studio)

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Set your backend URL** in `.env`:
   ```bash
   VITE_API_URL=https://your-campusradius-backend.run.app
   ```
   *(For local Android Emulator testing against `http://10.0.2.2:3000`, also set `CAPACITOR_ALLOW_CLEARTEXT=true`.)*
3. **Build, auto-generate/sync the Android project, and inject permissions:**
   ```bash
   npm run cap:sync
   ```
   *(Automatically creates `android/` and `android/gradlew` if missing, syncs `dist/`, and configures geolocation, camera, media, notification, and Bluetooth permissions in `AndroidManifest.xml`.)*
4. **Open in Android Studio & build the APK:**
   ```bash
   npm run cap:android
   ```
   Choose **Build → Build Bundle(s) / APK(s) → Build APK(s)** (or **Generate Signed Bundle / APK** for Play Store / release distribution).

---

## 3. Install & Build for iPhone / iPad (iOS)

Because Apple iOS does not allow sideloading `.apk` files, iPhone & iPad users have two native-grade options:

### Option A — Instant Home Screen Install (No Mac / App Store Required)
1. Open your deployed CampusRadius URL in **Safari** on iPhone or iPad.
2. Tap the **Get App** button (or Safari's **Share** icon) and choose **Add to Home Screen**.
3. Launch CampusRadius full-screen from the Home Screen icon.

### Option B — Native iOS App via Capacitor + Xcode (macOS)
1. Run:
   ```bash
   npm run cap:add:ios
   npm run cap:ios
   ```
2. In Xcode, configure your Apple Developer signing team and deploy to an iPhone, TestFlight, or the App Store.

---

## 4. Android WebView Permissions (Configured Automatically)

`scripts/configure-android-permissions.mjs` automatically configures `android/app/src/main/AndroidManifest.xml` with:
- **Geolocation**: `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, optional `hardware.location.gps` (served over `https://localhost` for secure-context `navigator.geolocation`).
- **Camera & Media Uploads**: `CAMERA`, `READ_MEDIA_IMAGES`, `READ_MEDIA_VIDEO`, `READ_EXTERNAL_STORAGE` (Android ≤ 12), optional `hardware.camera`.
- **Notifications & Nearby Bluetooth**: `POST_NOTIFICATIONS`, `BLUETOOTH_SCAN`, `BLUETOOTH_CONNECT`.
- **Backend CORS**: `server.ts` allows Capacitor origins (`https://localhost`, `capacitor://localhost`, `ionic://localhost`) and custom `ALLOWED_ORIGINS`.

---

## 5. Backend Setup (MongoDB Atlas)

The backend runs in zero-config in-memory mode by default, or persists to MongoDB Atlas when `MONGODB_URI` is set in `.env` or production environment variables.
