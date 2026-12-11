#!/usr/bin/env node
/**
 * Idempotently configures AndroidManifest.xml permissions and optional hardware features
 * required by CampusRadius inside a Capacitor Android WebView:
 * - Network / Socket.IO connectivity
 * - Geolocation (GPS + coarse location)
 * - Camera capture & QR scanning
 * - Photo & Reel media uploads (Android 13+ granular media + Android <=12 fallback)
 * - Nearby Bluetooth device discovery & notifications
 */
import fs from "node:fs";
import path from "node:path";

const manifestPath = path.resolve(
  process.cwd(),
  "android",
  "app",
  "src",
  "main",
  "AndroidManifest.xml"
);

if (!fs.existsSync(manifestPath)) {
  console.log(
    "[cap:permissions] android/ directory not found yet. Run `npm run cap:add:android` first to generate the Android Studio project."
  );
  process.exit(0);
}

const REQUIRED_PERMISSIONS = [
  { name: "android.permission.INTERNET" },
  { name: "android.permission.ACCESS_NETWORK_STATE" },
  { name: "android.permission.ACCESS_COARSE_LOCATION" },
  { name: "android.permission.ACCESS_FINE_LOCATION" },
  { name: "android.permission.CAMERA" },
  { name: "android.permission.READ_MEDIA_IMAGES" },
  { name: "android.permission.READ_MEDIA_VIDEO" },
  { name: "android.permission.READ_EXTERNAL_STORAGE", maxSdkVersion: "32" },
  { name: "android.permission.POST_NOTIFICATIONS" },
  { name: "android.permission.BLUETOOTH_SCAN" },
  { name: "android.permission.BLUETOOTH_CONNECT" },
];

const OPTIONAL_FEATURES = [
  "android.hardware.location.gps",
  "android.hardware.camera",
  "android.hardware.camera.autofocus",
];

let xml = fs.readFileSync(manifestPath, "utf8");
const additions = [];

for (const perm of REQUIRED_PERMISSIONS) {
  if (!xml.includes(`android:name="${perm.name}"`)) {
    const attrs = perm.maxSdkVersion
      ? `android:name="${perm.name}" android:maxSdkVersion="${perm.maxSdkVersion}"`
      : `android:name="${perm.name}"`;
    additions.push(`    <uses-permission ${attrs} />`);
  }
}

for (const feature of OPTIONAL_FEATURES) {
  if (!xml.includes(`android:name="${feature}"`)) {
    additions.push(
      `    <uses-feature android:name="${feature}" android:required="false" />`
    );
  }
}

if (additions.length === 0) {
  console.log("[cap:permissions] AndroidManifest.xml already has all CampusRadius permissions.");
  process.exit(0);
}

if (!xml.includes("</manifest>")) {
  console.error("[cap:permissions] Could not find closing </manifest> tag in AndroidManifest.xml.");
  process.exit(1);
}

xml = xml.replace(
  "</manifest>",
  `    <!-- CampusRadius WebView permissions (Geolocation, Camera/QR, Media Uploads, Notifications, Bluetooth) -->\n${additions.join("\n")}\n</manifest>`
);
fs.writeFileSync(manifestPath, xml, "utf8");
console.log(
  `[cap:permissions] Added ${additions.length} permission/feature entries to android/app/src/main/AndroidManifest.xml.`
);
