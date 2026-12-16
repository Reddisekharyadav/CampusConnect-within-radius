#!/usr/bin/env node
/**
 * Idempotently configures iOS Info.plist privacy usage descriptions required by
 * CampusRadius inside a Capacitor iOS WKWebView:
 * - Geolocation (NSLocationWhenInUseUsageDescription)
 * - Camera & QR scanning (NSCameraUsageDescription)
 * - Photo & Reel uploads (NSPhotoLibraryUsageDescription, NSPhotoLibraryAddUsageDescription)
 * - Video audio recording (NSMicrophoneUsageDescription)
 * - Nearby Bluetooth discovery (NSBluetoothAlwaysUsageDescription)
 */
import fs from "node:fs";
import path from "node:path";

const plistPath = path.resolve(process.cwd(), "ios", "App", "App", "Info.plist");

if (!fs.existsSync(plistPath)) {
  console.log(
    "[cap:ios-permissions] ios/App/App/Info.plist not found yet. Run `npm run cap:add:ios` first."
  );
  process.exit(0);
}

const REQUIRED_USAGE_KEYS = [
  [
    "NSLocationWhenInUseUsageDescription",
    "CampusRadius uses your live location only while the app is open to find nearby students within your chosen radius.",
  ],
  [
    "NSCameraUsageDescription",
    "CampusRadius uses your camera to take campus photos, record reels, and scan QR invite codes.",
  ],
  [
    "NSPhotoLibraryUsageDescription",
    "CampusRadius accesses your photo library so you can upload photos and reels to nearby campus drops.",
  ],
  [
    "NSPhotoLibraryAddUsageDescription",
    "CampusRadius can save shared campus photos and QR invite codes to your photo library.",
  ],
  [
    "NSMicrophoneUsageDescription",
    "CampusRadius uses your microphone when recording audio for campus video reels.",
  ],
  [
    "NSBluetoothAlwaysUsageDescription",
    "CampusRadius uses Bluetooth to assist with nearby device discovery on campus.",
  ],
];

let plist = fs.readFileSync(plistPath, "utf8");
const additions = [];

for (const [key, description] of REQUIRED_USAGE_KEYS) {
  if (!plist.includes(`<key>${key}</key>`)) {
    additions.push(`\t<key>${key}</key>\n\t<string>${description}</string>`);
  }
}

if (additions.length === 0) {
  console.log("[cap:ios-permissions] Info.plist already contains all CampusRadius usage descriptions.");
  process.exit(0);
}

const closingDictIndex = plist.lastIndexOf("</dict>");
if (closingDictIndex === -1) {
  console.error("[cap:ios-permissions] Could not find closing </dict> tag in Info.plist.");
  process.exit(1);
}

plist =
  plist.slice(0, closingDictIndex) +
  additions.join("\n") +
  "\n" +
  plist.slice(closingDictIndex);

fs.writeFileSync(plistPath, plist, "utf8");
console.log(
  `[cap:ios-permissions] Added ${additions.length} iOS privacy usage entries to ios/App/App/Info.plist.`
);
