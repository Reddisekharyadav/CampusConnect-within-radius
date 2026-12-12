#!/usr/bin/env node
/**
 * Ensures a valid Capacitor Android project (with android/gradlew and wrapper JAR)
 * exists, syncs the built web bundle (dist/) into android/, configures required Android
 * permissions, and guarantees android/gradlew has executable permissions.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const androidDir = path.join(rootDir, "android");
const gradlewPath = path.join(androidDir, "gradlew");
const wrapperJarPath = path.join(androidDir, "gradle", "wrapper", "gradle-wrapper.jar");
const wrapperPropsPath = path.join(androidDir, "gradle", "wrapper", "gradle-wrapper.properties");
const appGradlePath = path.join(androidDir, "app", "build.gradle");
const distDir = path.join(rootDir, "dist");

const npxCmd = process.platform === "win32" ? "npx.cmd" : "npx";
const nodeCmd = process.execPath;

function run(cmd, args) {
  console.log(`[cap:android] Running: ${cmd} ${args.join(" ")}`);
  execFileSync(cmd, args, {
    cwd: rootDir,
    stdio: "inherit",
    env: process.env,
  });
}

if (!fs.existsSync(distDir)) {
  console.log("[cap:android] dist/ not found; running `npm run build` first...");
  const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
  run(npmCmd, ["run", "build"]);
}

const hasValidAndroidProject =
  fs.existsSync(gradlewPath) &&
  fs.existsSync(wrapperJarPath) &&
  fs.existsSync(wrapperPropsPath) &&
  fs.existsSync(appGradlePath);

if (!hasValidAndroidProject) {
  if (fs.existsSync(androidDir)) {
    console.log(
      "[cap:android] Found incomplete android/ directory (missing gradlew, gradle-wrapper.jar, or app/build.gradle). Re-generating cleanly..."
    );
    fs.rmSync(androidDir, { recursive: true, force: true });
  }
  run(npxCmd, ["cap", "add", "android"]);
}

run(npxCmd, ["cap", "sync", "android"]);
run(nodeCmd, [path.join(rootDir, "scripts", "configure-android-permissions.mjs")]);

for (const requiredFile of [gradlewPath, wrapperJarPath, wrapperPropsPath, appGradlePath]) {
  if (!fs.existsSync(requiredFile)) {
    console.error(
      `[cap:android] ERROR: Required Android build file missing after sync: ${path.relative(rootDir, requiredFile)}`
    );
    process.exit(1);
  }
}

if (process.platform !== "win32") {
  fs.chmodSync(gradlewPath, 0o755);
}

console.log("[cap:android] Android project ready, wrapper JAR verified, and android/gradlew is executable.");
