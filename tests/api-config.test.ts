import { describe, expect, it } from "vitest";
import {
  resolveAndroidApkUrl,
  resolveApiBaseUrl,
  resolveIosIpaUrl,
  resolvePublicWebOrigin,
  resolveSocketUrl,
} from "../src/utils/apiConfig";

describe("Environment-Configurable API & Socket Base URL (VITE_API_URL)", () => {
  it("defaults to relative /api and same-origin Socket.IO when no env URL is configured", () => {
    expect(
      resolveApiBaseUrl({
        apiUrl: "",
        legacyApiBaseUrl: "",
        currentOrigin: "https://campusradius.run.app",
      })
    ).toBe("/api");

    expect(
      resolveSocketUrl({
        apiUrl: "",
        legacyApiBaseUrl: "",
        currentOrigin: "https://campusradius.run.app",
      })
    ).toBeUndefined();
  });

  it("normalizes VITE_API_URL with or without a trailing /api for both REST and Socket.IO", () => {
    expect(
      resolveApiBaseUrl({
        apiUrl: "https://campus-backend.run.app",
        currentOrigin: "https://localhost",
      })
    ).toBe("https://campus-backend.run.app/api");

    expect(
      resolveApiBaseUrl({
        apiUrl: "https://campus-backend.run.app/api/",
        currentOrigin: "https://localhost",
      })
    ).toBe("https://campus-backend.run.app/api");

    expect(
      resolveSocketUrl({
        apiUrl: "https://campus-backend.run.app/api/",
        currentOrigin: "https://localhost",
      })
    ).toBe("https://campus-backend.run.app");
  });

  it("falls back to legacy VITE_API_BASE_URL when VITE_API_URL is unset", () => {
    expect(
      resolveApiBaseUrl({
        apiUrl: "",
        legacyApiBaseUrl: "https://legacy-api.example.com/api",
        currentOrigin: "capacitor://localhost",
      })
    ).toBe("https://legacy-api.example.com/api");

    expect(
      resolveSocketUrl({
        apiUrl: "",
        legacyApiBaseUrl: "https://legacy-api.example.com/api",
        currentOrigin: "capacitor://localhost",
      })
    ).toBe("https://legacy-api.example.com");
  });

  it("allows local Android emulator backend URLs inside Capacitor while blocking stale http://localhost on public HTTPS web hosts", () => {
    expect(
      resolveApiBaseUrl({
        apiUrl: "http://10.0.2.2:3000",
        currentOrigin: "https://localhost",
      })
    ).toBe("http://10.0.2.2:3000/api");

    expect(
      resolveApiBaseUrl({
        apiUrl: "http://localhost:3000",
        currentOrigin: "https://campusradius.run.app",
      })
    ).toBe("/api");

    expect(
      resolveSocketUrl({
        apiUrl: "http://localhost:3000",
        currentOrigin: "https://campusradius.run.app",
      })
    ).toBeUndefined();
  });

  it("rejects unsafe URL schemes and uses the deployed VITE_API_URL origin for QR invites inside Capacitor WebViews", () => {
    expect(
      resolveApiBaseUrl({
        apiUrl: "javascript:alert(1)",
        currentOrigin: "https://localhost",
      })
    ).toBe("/api");

    expect(
      resolveSocketUrl({
        apiUrl: "data:text/html,test",
        currentOrigin: "https://localhost",
      })
    ).toBeUndefined();

    expect(
      resolvePublicWebOrigin({
        apiUrl: "https://campus-backend.run.app/api",
        currentOrigin: "https://localhost",
      })
    ).toBe("https://campus-backend.run.app");

    expect(
      resolvePublicWebOrigin({
        apiUrl: "https://campus-backend.run.app/api",
        currentOrigin: "https://web-frontend.example.com",
      })
    ).toBe("https://web-frontend.example.com");
  });

  it("validates optional direct Android APK and iOS IPA download URLs safely", () => {
    expect(
      resolveAndroidApkUrl("https://github.com/org/repo/releases/latest/download/app-debug.apk")
    ).toBe("https://github.com/org/repo/releases/latest/download/app-debug.apk");
    expect(resolveAndroidApkUrl("javascript:alert(1)")).toBeNull();
    expect(resolveAndroidApkUrl("data:application/vnd.android.package-archive;base64,AA==")).toBeNull();
    expect(resolveAndroidApkUrl("")).toBeNull();

    expect(
      resolveIosIpaUrl("https://github.com/org/repo/releases/latest/download/CampusRadius-iOS-unsigned.ipa")
    ).toBe("https://github.com/org/repo/releases/latest/download/CampusRadius-iOS-unsigned.ipa");
    expect(resolveIosIpaUrl("javascript:alert(1)")).toBeNull();
    expect(resolveIosIpaUrl("")).toBeNull();
  });
});
