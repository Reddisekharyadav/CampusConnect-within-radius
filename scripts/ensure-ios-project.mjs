#!/usr/bin/env node
/**
 * Ensures a valid Capacitor iOS project (ios/App/App.xcodeproj) exists,
 * syncs the built web bundle (dist/) into ios/, and configures required iOS
 * Info.plist privacy descriptions.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const iosDir = path.join(rootDir, "ios");
const pbxprojPath = path.join(iosDir, "App", "App.xcodeproj", "project.pbxproj");
const plistPath = path.join(iosDir, "App", "App", "Info.plist");
const distDir = path.join(rootDir, "dist");

const npxCmd = process.platform === "win32" ? "npx.cmd" : "npx";
const nodeCmd = process.execPath;

function run(cmd, args) {
  console.log(`[cap:ios] Running: ${cmd} ${args.join(" ")}`);
  execFileSync(cmd, args, {
    cwd: rootDir,
    stdio: "inherit",
    env: process.env,
  });
}

if (!fs.existsSync(distDir)) {
  console.log("[cap:ios] dist/ not found; running `npm run build` first...");
  const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
  run(npmCmd, ["run", "build"]);
}

const hasValidIosProject = fs.existsSync(pbxprojPath) && fs.existsSync(plistPath);

if (!hasValidIosProject) {
  if (fs.existsSync(iosDir)) {
    console.log(
      "[cap:ios] Found incomplete ios/ directory (missing App.xcodeproj or Info.plist). Re-generating cleanly..."
    );
    fs.rmSync(iosDir, { recursive: true, force: true });
  }
  run(npxCmd, ["cap", "add", "ios"]);
}

// On Linux (no macOS/CocoaPods), `cap copy ios` still syncs web assets cleanly while
// `cap sync ios` runs full plugin + pod sync on macOS.
if (process.platform === "darwin") {
  run(npxCmd, ["cap", "sync", "ios"]);
} else {
  run(npxCmd, ["cap", "copy", "ios"]);
}

run(nodeCmd, [path.join(rootDir, "scripts", "configure-ios-permissions.mjs")]);

for (const requiredFile of [pbxprojPath, plistPath]) {
  if (!fs.existsSync(requiredFile)) {
    console.error(
      `[cap:ios] ERROR: Required iOS build file missing after sync: ${path.relative(rootDir, requiredFile)}`
    );
    process.exit(1);
  }
}

console.log("[cap:ios] iOS project ready and Info.plist permissions configured.");
