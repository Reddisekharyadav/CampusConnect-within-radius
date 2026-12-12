export interface ApiConfigOptions {
  apiUrl?: string;
  legacyApiBaseUrl?: string;
  currentOrigin?: string;
  isExtension?: boolean;
  storedExtensionUrl?: string | null;
}

function readEnvStrings(): {
  apiUrl: string;
  legacyApiBaseUrl: string;
  isExtension: boolean;
} {
  const env = (import.meta.env ?? {}) as Record<string, string | boolean | undefined>;
  return {
    apiUrl: typeof env.VITE_API_URL === "string" ? env.VITE_API_URL.trim() : "",
    legacyApiBaseUrl:
      typeof env.VITE_API_BASE_URL === "string" ? env.VITE_API_BASE_URL.trim() : "",
    isExtension: env.VITE_IS_EXTENSION === "true",
  };
}

function getRuntimeOrigin(override?: string): string {
  if (typeof override === "string") return override.trim();
  if (typeof window !== "undefined" && window.location?.origin) {
    return window.location.origin;
  }
  return "";
}

function isLocalhostOrigin(origin: string): boolean {
  if (!origin) return false;
  return /^(https?|capacitor|ionic):\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
}

function isPublicHttpsOrigin(origin: string): boolean {
  if (!origin) return false;
  return /^https:\/\//i.test(origin) && !isLocalhostOrigin(origin);
}

/**
 * Parse and validate an absolute http(s) URL, rejecting unsafe schemes like javascript: or data:.
 */
function parseHttpUrl(raw: string): URL | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function readConfiguredRawUrl(options?: ApiConfigOptions): string {
  const env = readEnvStrings();
  const isExtension = options?.isExtension ?? env.isExtension;

  if (isExtension) {
    if (options && "storedExtensionUrl" in options) {
      const stored = options.storedExtensionUrl?.trim();
      if (stored) return stored;
    } else if (typeof window !== "undefined") {
      try {
        const stored = window.localStorage.getItem("campusradius_api_url")?.trim();
        if (stored) return stored;
      } catch {
        // Ignore storage failures in restricted contexts
      }
    }
  }

  const primary = (options?.apiUrl ?? env.apiUrl).trim();
  if (primary) return primary;

  return (options?.legacyApiBaseUrl ?? env.legacyApiBaseUrl).trim();
}

/**
 * Resolve the REST API base URL (ending in `/api`).
 * Supports `VITE_API_URL` (preferred) and `VITE_API_BASE_URL` (legacy fallback).
 * Examples:
 *  - "" -> "/api"
 *  - "https://campus.run.app" -> "https://campus.run.app/api"
 *  - "https://campus.run.app/api" -> "https://campus.run.app/api"
 *  - "https://campus.run.app/api/" -> "https://campus.run.app/api"
 */
export function resolveApiBaseUrl(options?: ApiConfigOptions): string {
  const configured = readConfiguredRawUrl(options);
  if (!configured) return "/api";

  if (configured.startsWith("/")) {
    const trimmed = configured.replace(/\/+$/, "");
    return trimmed || "/api";
  }

  const parsed = parseHttpUrl(configured);
  if (!parsed) return "/api";

  const currentOrigin = getRuntimeOrigin(options?.currentOrigin);
  // Guard against stale http://localhost URLs accidentally baked into a public HTTPS web deploy,
  // while still permitting local LAN/emulator backend testing inside Capacitor Android WebViews.
  if (
    isPublicHttpsOrigin(currentOrigin) &&
    parsed.protocol === "http:" &&
    /^(localhost|127\.0\.0\.1)$/i.test(parsed.hostname)
  ) {
    return "/api";
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, "");
  if (!cleanPath || cleanPath === "/") {
    return `${parsed.origin}/api`;
  }
  if (/\/api$/i.test(cleanPath)) {
    return `${parsed.origin}${cleanPath}`;
  }
  return `${parsed.origin}${cleanPath}/api`;
}

/**
 * Resolve the Socket.IO server origin (without `/api`) from `VITE_API_URL` / `VITE_API_BASE_URL`.
 * Returns `undefined` when same-origin hosting is used so Socket.IO connects to `window.location.origin`.
 */
export function resolveSocketUrl(options?: ApiConfigOptions): string | undefined {
  const configured = readConfiguredRawUrl(options);
  if (!configured || configured.startsWith("/")) {
    return undefined;
  }

  const parsed = parseHttpUrl(configured);
  if (!parsed) return undefined;

  const currentOrigin = getRuntimeOrigin(options?.currentOrigin);
  if (
    isPublicHttpsOrigin(currentOrigin) &&
    parsed.protocol === "http:" &&
    /^(localhost|127\.0\.0\.1)$/i.test(parsed.hostname)
  ) {
    return undefined;
  }

  return parsed.origin;
}

/**
 * Resolve the public origin to embed in shareable QR invite links (`?hi=<token>`).
 * Inside a Capacitor Android WebView (`https://localhost` or `capacitor://localhost`),
 * prefer the deployed `VITE_API_URL` origin so other phones scanning the QR code open
 * the live web app instead of `localhost`.
 */
export function resolvePublicWebOrigin(options?: ApiConfigOptions): string {
  const currentOrigin = getRuntimeOrigin(options?.currentOrigin);
  const remoteOrigin = resolveSocketUrl(options);

  if (remoteOrigin && isLocalhostOrigin(currentOrigin)) {
    return remoteOrigin;
  }
  return currentOrigin || remoteOrigin || "";
}

/**
 * Resolve an optional direct Android APK download URL from `VITE_ANDROID_APK_URL`.
 * Only accepts valid http(s) URLs to prevent unsafe schemes.
 */
export function resolveAndroidApkUrl(override?: string): string | null {
  const env = (import.meta.env ?? {}) as Record<string, string | boolean | undefined>;
  const raw =
    typeof override === "string"
      ? override.trim()
      : typeof env.VITE_ANDROID_APK_URL === "string"
        ? env.VITE_ANDROID_APK_URL.trim()
        : "";
  if (!raw) return null;
  const parsed = parseHttpUrl(raw);
  return parsed ? parsed.toString() : null;
}
