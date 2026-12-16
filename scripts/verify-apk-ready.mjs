#!/usr/bin/env node
/**
 * Preflight verifier for CampusRadius Android APK & multi-OS builds.
 * Checks lockfile parity, Capacitor config, Android Gradle project & wrapper files,
 * manifest permissions, Gradle Maven mirror script, and GitHub Actions workflows.
 */
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const errors = [];
const warnings = [];
const passed = [];

function check(label, condition, detail = "") {
  if (condition) {
    passed.push(label);
  } else {
    errors.push(detail ? `${label}: ${detail}` : label);
  }
}

// 1. package.json & package-lock.json parity
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const lockPath = path.join(root, "package-lock.json");
check("package-lock.json exists", fs.existsSync(lockPath));
if (fs.existsSync(lockPath)) {
  const lock = JSON.parse(fs.readFileSync(lockPath, "utf8"));
  const lockDeps = lock.packages?.[""]?.dependencies ?? {};
  const missingInLock = Object.keys(pkg.dependencies ?? {}).filter((dep) => !lockDeps[dep]);
  check(
    "package-lock.json in sync with package.json dependencies",
    missingInLock.length === 0,
    `Missing in lockfile: ${missingInLock.join(", ")}`
  );
}

// 2. Capacitor v7 version alignment (Node 20/22/24 compatible)
for (const capPkg of ["@capacitor/core", "@capacitor/cli", "@capacitor/android", "@capacitor/ios"]) {
  check(
    `${capPkg} pinned to v7`,
    typeof pkg.dependencies?.[capPkg] === "string" && pkg.dependencies[capPkg].startsWith("^7"),
    `Found ${pkg.dependencies?.[capPkg]}`
  );
}

// 3. Capacitor config & built web assets
check("capacitor.config.ts exists", fs.existsSync(path.join(root, "capacitor.config.ts")));
check("dist/index.html built", fs.existsSync(path.join(root, "dist", "index.html")));
check(
  "dist/manifest.webmanifest built",
  fs.existsSync(path.join(root, "dist", "manifest.webmanifest"))
);

// 4. Android native project & Gradle wrapper integrity
const requiredAndroidFiles = [
  "android/gradlew",
  "android/gradlew.bat",
  "android/build.gradle",
  "android/settings.gradle",
  "android/variables.gradle",
  "android/capacitor.settings.gradle",
  "android/app/build.gradle",
  "android/app/capacitor.build.gradle",
  "android/app/src/main/AndroidManifest.xml",
  "android/app/src/main/assets/public/index.html",
  "android/app/src/main/assets/capacitor.config.json",
  "android/gradle/wrapper/gradle-wrapper.jar",
  "android/gradle/wrapper/gradle-wrapper.properties",
];
for (const rel of requiredAndroidFiles) {
  check(`Android file ${rel}`, fs.existsSync(path.join(root, rel)));
}

const gradlewStat = fs.existsSync(path.join(root, "android/gradlew"))
  ? fs.statSync(path.join(root, "android/gradlew"))
  : null;
if (process.platform !== "win32" && gradlewStat) {
  check("android/gradlew has executable bit (+x)", (gradlewStat.mode & 0o111) !== 0);
}

// 5. AndroidManifest.xml required permissions
const manifestPath = path.join(root, "android/app/src/main/AndroidManifest.xml");
if (fs.existsSync(manifestPath)) {
  const manifest = fs.readFileSync(manifestPath, "utf8");
  for (const perm of [
    "android.permission.INTERNET",
    "android.permission.ACCESS_FINE_LOCATION",
    "android.permission.ACCESS_COARSE_LOCATION",
    "android.permission.CAMERA",
    "android.permission.READ_MEDIA_IMAGES",
    "android.permission.READ_MEDIA_VIDEO",
    "android.permission.POST_NOTIFICATIONS",
  ]) {
    check(`AndroidManifest includes ${perm}`, manifest.includes(perm));
  }
}

// 6. Gradle Maven mirror init script sanity check (no Project-only uri() calls)
const initGradle = fs.readFileSync(
  path.join(root, "scripts/gradle-maven-mirror.init.gradle"),
  "utf8"
);
check(
  "gradle-maven-mirror.init.gradle uses java.net.URI.create (no bare uri() calls)",
  initGradle.includes("java.net.URI.create") && !/\buri\(/.test(initGradle)
);

// 7. iOS native project & Info.plist permissions
const requiredIosFiles = [
  "ios/App/App.xcodeproj/project.pbxproj",
  "ios/App/App/Info.plist",
  "ios/App/App/public/index.html",
  "ios/App/Podfile",
];
for (const rel of requiredIosFiles) {
  check(`iOS file ${rel}`, fs.existsSync(path.join(root, rel)));
}
const iosPlistPath = path.join(root, "ios/App/App/Info.plist");
if (fs.existsSync(iosPlistPath)) {
  const plist = fs.readFileSync(iosPlistPath, "utf8");
  for (const key of [
    "NSLocationWhenInUseUsageDescription",
    "NSCameraUsageDescription",
    "NSPhotoLibraryUsageDescription",
  ]) {
    check(`iOS Info.plist includes ${key}`, plist.includes(`<key>${key}</key>`));
  }
}

// 8. GitHub Actions workflows checks (Android, iOS, Server Bundle, CI)
const workflows = [
  ".github/workflows/build-android-apk.yml",
  ".github/workflows/capacitor-android-apk.yml",
  ".github/workflows/build-ios-ipa.yml",
  ".github/workflows/ci-and-apk.yml",
];
for (const wf of workflows) {
  const content = fs.readFileSync(path.join(root, wf), "utf8");
  check(`${wf} uses stable actions (@v4, no nonexistent @v6)`, !/@v6\b/.test(content));
  check(
    `${wf} avoids setup-java cache:gradle before android/ exists`,
    !/cache:\s*["']?gradle["']?/.test(content)
  );
  if (wf.includes("apk")) {
    check(`${wf} applies Google Maven Central mirror`, content.includes("gradle-maven-mirror.init.gradle"));
  }
}

// 9. Server bundle completeness in ci-and-apk.yml
const ciWorkflow = fs.readFileSync(path.join(root, ".github/workflows/ci-and-apk.yml"), "utf8");
check(
  "ci-and-apk.yml server bundle copies server.ts runtime imports (deviceSignal.ts + types.ts)",
  ciWorkflow.includes("src/utils/deviceSignal.ts") && ciWorkflow.includes("src/types.ts")
);

// 10. .gitignore check (must not ignore android/gradlew or gradle-wrapper.jar)
const gitignore = fs.readFileSync(path.join(root, ".gitignore"), "utf8");
check(
  ".gitignore does not ignore android/ or *.jar",
  !/^android\/?\s*$/m.test(gitignore) && !/^\*\.jar\s*$/m.test(gitignore)
);

// 11. Optional notice if local JDK/Xcode aren't installed in this container
if (!process.env.JAVA_HOME) {
  warnings.push(
    "Local container has no JDK/Android SDK or macOS Xcode; Android APK and iOS IPA compile on GitHub Actions or locally in Android Studio / Xcode."
  );
}

console.log(`\nAll-OS Mobile & Server Preflight Summary: ${passed.length} passed, ${errors.length} failed, ${warnings.length} warnings`);
for (const w of warnings) {
  console.warn(`  [WARN] ${w}`);
}
if (errors.length > 0) {
  for (const e of errors) {
    console.error(`  [FAIL] ${e}`);
  }
  process.exit(1);
}
console.log("All Android APK, iOS IPA, and Server Bundle build prerequisites verified successfully.");
