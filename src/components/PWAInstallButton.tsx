import { useEffect, useState } from "react";
import {
  Check,
  Copy,
  Download,
  QrCode,
  Share,
  Smartphone,
  WifiOff,
  X,
} from "lucide-react";
import QRCode from "qrcode";
import { useOnlineStatus, usePWAInstall } from "../hooks/usePWAInstall";
import { resolveAndroidApkUrl, resolveIosIpaUrl, resolvePublicWebOrigin } from "../utils/apiConfig";

type DeviceTab = "android" | "ios" | "qr";

export function PWAInstallButton({ compact = false }: Readonly<{ compact?: boolean }>) {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<DeviceTab>("android");
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [installing, setInstalling] = useState(false);

  const apkUrl = resolveAndroidApkUrl();
  const ipaUrl = resolveIosIpaUrl();
  const shareUrl = resolvePublicWebOrigin() || (typeof window !== "undefined" ? window.location.origin : "");

  useEffect(() => {
    if (!open) return;
    if (isIOS) {
      setActiveTab("ios");
    } else if (isAndroid) {
      setActiveTab("android");
    } else {
      setActiveTab("qr");
    }
  }, [open, isIOS, isAndroid]);

  useEffect(() => {
    if (!open || !shareUrl) return;
    let active = true;
    QRCode.toDataURL(shareUrl, {
      width: 220,
      margin: 2,
      color: { dark: "#0f172a", light: "#ffffff" },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [open, shareUrl]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  if (isInstalled) {
    return null;
  }

  const handleDirectInstall = async () => {
    setInstalling(true);
    try {
      const accepted = await install();
      if (accepted) {
        setOpen(false);
      }
    } finally {
      setInstalling(false);
    }
  };

  const handleCopyLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  };

  const buttonLabel = compact
    ? isInstallable
      ? "Install"
      : "Get App"
    : "Download / Install on Any Phone";

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          compact
            ? "min-h-[36px] px-3 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            : "w-full min-h-[44px] px-5 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 text-sm font-semibold hover:bg-blue-100 dark:hover:bg-blue-950/80 inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
        }
      >
        <Download size={14} aria-hidden="true" />
        <span>{buttonLabel}</span>
      </button>

      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 dark:bg-black/75 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="all-os-install-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3
                  id="all-os-install-title"
                  className="text-base font-semibold text-slate-950 dark:text-slate-50"
                >
                  Get CampusRadius on Any Phone
                </h3>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  Works on Android, iPhone, iPad, HarmonyOS, and desktop browsers.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close download and install options"
                className="w-9 h-9 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div
              role="tablist"
              aria-label="Choose your phone operating system"
              className="mt-4 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 p-1"
            >
              {(
                [
                  { id: "android", label: "Android", Icon: Smartphone },
                  { id: "ios", label: "iPhone / iPad", Icon: Share },
                  { id: "qr", label: "Any Phone", Icon: QrCode },
                ] as const
              ).map(({ id, label, Icon }) => {
                const selected = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setActiveTab(id)}
                    className={`min-h-[38px] px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      selected
                        ? "bg-white dark:bg-slate-900 text-slate-950 dark:text-white shadow-sm"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                    }`}
                  >
                    <Icon size={13} aria-hidden="true" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            {activeTab === "android" ? (
              <div className="mt-4 space-y-3" role="tabpanel">
                {isInstallable ? (
                  <button
                    type="button"
                    disabled={installing}
                    onClick={handleDirectInstall}
                    className="w-full min-h-[44px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Download size={16} aria-hidden="true" />
                    <span>{installing ? "Opening installer…" : "Install CampusRadius App"}</span>
                  </button>
                ) : null}

                {apkUrl ? (
                  <a
                    href={apkUrl}
                    download
                    rel="noopener noreferrer"
                    className="w-full min-h-[44px] px-4 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-950/80 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <Download size={16} aria-hidden="true" />
                    <span>Download Universal Android APK</span>
                  </a>
                ) : null}

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 p-3.5">
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Install directly from Chrome, Edge, or Samsung Internet
                  </p>
                  <ol className="mt-2 space-y-1.5 text-xs text-slate-600 dark:text-slate-300 list-decimal list-inside">
                    <li>
                      Open CampusRadius in <strong className="text-slate-900 dark:text-white">Chrome</strong> or{" "}
                      <strong className="text-slate-900 dark:text-white">Samsung Internet</strong>.
                    </li>
                    <li>
                      Tap the browser menu (<strong className="text-slate-900 dark:text-white">⋮</strong>) in the top corner.
                    </li>
                    <li>
                      Tap <strong className="text-slate-900 dark:text-white">Install app</strong> or{" "}
                      <strong className="text-slate-900 dark:text-white">Add to Home screen</strong>.
                    </li>
                  </ol>
                </div>
              </div>
            ) : null}

            {activeTab === "ios" ? (
              <div className="mt-4 space-y-3" role="tabpanel">
                {ipaUrl ? (
                  <a
                    href={ipaUrl}
                    download
                    rel="noopener noreferrer"
                    className="w-full min-h-[44px] px-4 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-200 hover:bg-blue-100 dark:hover:bg-blue-950/80 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <Download size={16} aria-hidden="true" />
                    <span>Download iOS Package (.ipa)</span>
                  </a>
                ) : null}

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 p-3.5">
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Install on iPhone &amp; iPad (No App Store or APK needed)
                  </p>
                  <ol className="mt-2 space-y-2 text-xs text-slate-600 dark:text-slate-300 list-decimal list-inside">
                    <li>
                      Open this link in <strong className="text-slate-900 dark:text-white">Safari</strong> on your iPhone or iPad.
                    </li>
                    <li>
                      Tap the <strong className="text-slate-900 dark:text-white">Share</strong> button at the bottom of the screen.
                    </li>
                    <li>
                      Scroll down and tap{" "}
                      <strong className="text-slate-900 dark:text-white">Add to Home Screen</strong>.
                    </li>
                    <li>
                      Tap <strong className="text-slate-900 dark:text-white">Add</strong> to launch CampusRadius full-screen like a native app.
                    </li>
                  </ol>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Apple iOS blocks .apk files by design—adding to your Home Screen installs the full CampusRadius app natively on iOS.
                </p>
              </div>
            ) : null}

            {activeTab === "qr" ? (
              <div className="mt-4 space-y-3" role="tabpanel">
                <div className="flex flex-col items-center rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 p-4 text-center">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt="QR code to open CampusRadius on any phone"
                      className="w-40 h-40 rounded-xl bg-white p-2 border border-slate-200 dark:border-slate-700"
                    />
                  ) : (
                    <div className="w-40 h-40 rounded-xl bg-slate-200 dark:bg-slate-800 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
                      Generating QR…
                    </div>
                  )}
                  <p className="mt-3 text-xs text-slate-600 dark:text-slate-300">
                    Scan with any phone camera (Android, iPhone, HarmonyOS) to open and install instantly.
                  </p>
                </div>

                {shareUrl ? (
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="w-full min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    {copied ? (
                      <>
                        <Check size={14} className="text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                        <span>Link Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy size={14} aria-hidden="true" />
                        <span>Copy App Link</span>
                      </>
                    )}
                  </button>
                ) : null}

                {isInstallable ? (
                  <button
                    type="button"
                    disabled={installing}
                    onClick={handleDirectInstall}
                    className="w-full min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Download size={14} aria-hidden="true" />
                    <span>{installing ? "Opening installer…" : "Install on This Device"}</span>
                  </button>
                ) : null}
              </div>
            ) : null}

            <button
              type="button"
              onClick={() => setOpen(false)}
              className="mt-5 w-full min-h-[42px] rounded-xl bg-slate-900 dark:bg-slate-800 text-white text-sm font-semibold hover:bg-slate-800 dark:hover:bg-slate-700 transition-colors cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-16 md:bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-lg"
    >
      <WifiOff size={14} aria-hidden="true" />
      <span>Offline shell active — live nearby radar resumes when back online.</span>
    </div>
  );
}
