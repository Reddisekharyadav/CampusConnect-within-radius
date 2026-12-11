import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import QRCode from "qrcode";
import {
  Bluetooth,
  Check,
  Copy,
  Laptop,
  MessageCircle,
  Monitor,
  QrCode,
  Radio,
  RefreshCw,
  Send,
  Share2,
  Shield,
  Shuffle,
  Smartphone,
  Tablet,
  Wifi,
  X,
} from "lucide-react";
import { useNearbyDevices } from "../hooks/useNearbyDevices";
import { ThemeToggle } from "./ThemeToggle";
import type {
  Coordinates,
  DeviceFormFactor,
  DeviceMatchReason,
  SignalBars,
} from "../types";

function DeviceTypeIcon({
  type,
  size = 18,
}: Readonly<{
  type: DeviceFormFactor;
  size?: number;
}>) {
  switch (type) {
    case "phone":
      return <Smartphone size={size} aria-hidden="true" />;
    case "tablet":
      return <Tablet size={size} aria-hidden="true" />;
    case "desktop":
      return <Monitor size={size} aria-hidden="true" />;
    default:
      return <Laptop size={size} aria-hidden="true" />;
  }
}

function matchReasonLabel(reason: DeviceMatchReason): string {
  switch (reason) {
    case "direct_invite":
      return "Direct invite";
    case "wifi_and_bluetooth":
      return "Same Wi-Fi + Bluetooth";
    case "bluetooth_beacon":
      return "Bluetooth nearby";
    case "nearby_code":
      return "Nearby code";
    default:
      return "Same Wi-Fi";
  }
}

function formatMessageTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function SignalStrengthIndicator({
  bars,
  proximityLabel,
  approxDistanceLabel,
  compact = false,
}: Readonly<{
  bars: SignalBars;
  proximityLabel: string;
  approxDistanceLabel: string;
  compact?: boolean;
}>) {
  const activeBarClass =
    bars === 4
      ? "bg-emerald-500 dark:bg-emerald-400"
      : bars === 3
      ? "bg-blue-600 dark:bg-blue-400"
      : bars === 2
      ? "bg-amber-500 dark:bg-amber-400"
      : "bg-slate-400 dark:bg-slate-500";

  const distanceTextClass =
    bars === 4
      ? "text-emerald-700 dark:text-emerald-400"
      : bars === 3
      ? "text-blue-700 dark:text-blue-400"
      : bars === 2
      ? "text-amber-700 dark:text-amber-400"
      : "text-slate-500 dark:text-slate-400";

  const barHeights = ["h-1.5", "h-2.5", "h-3.5", "h-[18px]"];

  return (
    <div
      role="meter"
      aria-valuemin={1}
      aria-valuemax={4}
      aria-valuenow={bars}
      aria-label={`Signal strength ${bars} of 4 bars, ${proximityLabel}, ${approxDistanceLabel}`}
      data-signal-bars={bars}
      title={`${proximityLabel} · ${approxDistanceLabel}`}
      className="flex items-center gap-2 shrink-0"
    >
      <div className="flex items-end gap-[2.5px] h-[18px]" aria-hidden="true">
        {barHeights.map((heightClass, index) => {
          const filled = index < bars;
          return (
            <span
              key={heightClass}
              className={`w-[3.5px] rounded-[1.5px] transition-colors ${heightClass} ${
                filled ? activeBarClass : "bg-slate-200 dark:bg-slate-700"
              }`}
            />
          );
        })}
      </div>

      <div className={compact ? "flex items-center gap-1.5" : "text-right leading-tight"}>
        <div
          className={`text-xs font-mono tabular-nums font-semibold whitespace-nowrap ${distanceTextClass}`}
        >
          {approxDistanceLabel}
        </div>
        {compact ? (
          <span className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
            · {proximityLabel}
          </span>
        ) : (
          <div className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
            {proximityLabel}
          </div>
        )}
      </div>
    </div>
  );
}

export function NearbyDevicesPanel({
  active = true,
  initialInviteToken,
  coords,
  showThemeToggleInToolbar = false,
}: Readonly<{
  active?: boolean;
  initialInviteToken?: string;
  coords?: Coordinates | null;
  showThemeToggleInToolbar?: boolean;
}>) {
  const {
    isConnected,
    isScanning,
    selfDevice,
    peers,
    activeChannelId,
    setActiveChannelId,
    messagesByChannel,
    unreadByChannel,
    roomCode,
    applyRoomCode,
    inviteUrl,
    inviteGreeting,
    inviteNotice,
    dismissInviteNotice,
    updateInviteGreeting,
    canNativeShare,
    shareInviteNative,
    bluetoothSupported,
    bluetoothDevices,
    bluetoothScanning,
    bluetoothStatus,
    linkedBluetoothBeacon,
    scanBluetooth,
    linkBluetoothBeacon,
    clearBluetoothBeacon,
    scanNow,
    rotateDeviceId,
    sendMessage,
    error,
  } = useNearbyDevices(active, initialInviteToken, coords);

  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [codeEditorOpen, setCodeEditorOpen] = useState(false);
  const [codeDraft, setCodeDraft] = useState(roomCode);
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [shareFeedback, setShareFeedback] = useState("");
  const [copiedLink, setCopiedLink] = useState(false);
  const chatScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!inviteUrl) {
      setQrDataUrl("");
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(inviteUrl, {
      width: 220,
      margin: 2,
      errorCorrectionLevel: "M",
      color: {
        dark: "#0f172a",
        light: "#ffffff",
      },
    })
      .then((dataUrl) => {
        if (!cancelled) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl("");
      });
    return () => {
      cancelled = true;
    };
  }, [inviteUrl]);

  const activePeer = useMemo(
    () => peers.find((peer) => peer.deviceId === activeChannelId) ?? null,
    [peers, activeChannelId]
  );

  // If the currently selected direct device disconnects, keep messages readable or show offline notice
  const isDirectChannel = activeChannelId !== "broadcast";
  const activeMessages = messagesByChannel[activeChannelId] ?? [];

  useEffect(() => {
    const el = chatScrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [activeMessages.length, activeChannelId]);

  const handleSend = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!draft.trim() || sending) return;
    setSending(true);
    setSendError("");
    const result = await sendMessage(activeChannelId, draft);
    setSending(false);
    if (result.ok) {
      setDraft("");
    } else if (result.error) {
      setSendError(result.error);
    }
  };

  const handleApplyRoomCode = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    applyRoomCode(codeDraft);
    setCodeEditorOpen(false);
  };

  const handleCopyShareLink = async () => {
    const targetUrl = inviteUrl || window.location.href;
    try {
      await navigator.clipboard.writeText(targetUrl);
      setCopiedLink(true);
      setShareFeedback("Instant 'Hi' link copied—send it anywhere to start chatting with no app.");
      window.setTimeout(() => setCopiedLink(false), 2400);
    } catch {
      setShareFeedback("Select and copy the invite link below.");
    }
  };

  const handleNativeShareHi = async () => {
    setShareFeedback("");
    const result = await shareInviteNative();
    if (result === "shared") {
      setShareFeedback("Invite sent—when they tap it, your 'Hi' opens right in their browser.");
    } else if (result === "unsupported") {
      await handleCopyShareLink();
    }
  };

  const selfCode = selfDevice?.deviceCode ?? "Assigning ID…";
  const selfPlatform = selfDevice?.platformLabel ?? "Detecting device…";
  const activeHeaderTitle = isDirectChannel
    ? activePeer?.deviceCode ?? "Disconnected device"
    : roomCode
    ? `Everyone on code ${roomCode}`
    : "Everyone on this Wi-Fi";

  const activeHeaderMeta = isDirectChannel
    ? activePeer
      ? `${activePeer.platformLabel} · ${matchReasonLabel(activePeer.matchReason)}`
      : "Device left range"
    : `${peers.length} ${peers.length === 1 ? "nearby device" : "nearby devices"} online · No username`;

  return (
    <div className="space-y-4">
      {/* Top Anonymous Device Identity & Scan Controls Bar */}
      <section
        aria-label="Your anonymous nearby device"
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/70 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <DeviceTypeIcon type={selfDevice?.deviceType ?? "laptop"} size={20} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <h2 className="text-sm sm:text-base font-bold text-slate-950 dark:text-slate-50 font-mono tabular-nums">
                  {selfCode}
                </h2>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                  ·
                </span>
                <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  {isConnected
                    ? roomCode
                      ? `Channel ${roomCode}`
                      : "Same Wi-Fi radar live"
                    : "Connecting…"}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {selfPlatform} · Anonymous (No username)
                {linkedBluetoothBeacon ? ` · BT beacon: ${linkedBluetoothBeacon}` : ""}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {showThemeToggleInToolbar ? <ThemeToggle /> : null}

            <button
              type="button"
              onClick={() => {
                setShareFeedback("");
                setInviteModalOpen(true);
              }}
              disabled={!inviteUrl}
              className="min-h-[40px] px-3.5 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-50 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <QrCode size={14} aria-hidden="true" />
              Send &ldquo;Hi&rdquo; (No App)
            </button>

            <button
              type="button"
              onClick={scanNow}
              disabled={!isConnected || isScanning}
              className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-60 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw
                size={14}
                className={isScanning ? "animate-spin" : ""}
                aria-hidden="true"
              />
              {isScanning ? "Scanning…" : "Scan Wi-Fi"}
            </button>

            <button
              type="button"
              onClick={() => {
                setCodeDraft(roomCode);
                setCodeEditorOpen((open) => !open);
              }}
              className={`min-h-[40px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                roomCode || codeEditorOpen
                  ? "border-blue-500 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300"
                  : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
              }`}
            >
              <Radio size={14} aria-hidden="true" />
              {roomCode ? `Code: ${roomCode}` : "Nearby Code"}
            </button>

            <button
              type="button"
              onClick={rotateDeviceId}
              disabled={!isConnected}
              title="Generate a fresh anonymous device ID and clear session messages"
              className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Shuffle size={14} aria-hidden="true" />
              New ID
            </button>
          </div>
        </div>

        {/* Optional Nearby Hotspot / Cross-Network Code Matcher */}
        {codeEditorOpen ? (
          <form
            onSubmit={handleApplyRoomCode}
            className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2"
          >
            <label
              htmlFor="nearby-device-code"
              className="text-xs font-medium text-slate-600 dark:text-slate-300"
            >
              Different Wi-Fi or mobile data? Enter the same short code on both devices:
            </label>
            <div className="flex items-center gap-2 flex-1 min-w-[220px]">
              <input
                id="nearby-device-code"
                type="text"
                value={codeDraft}
                onChange={(e) => setCodeDraft(e.target.value)}
                placeholder="e.g. LAB42 (leave blank for auto Wi-Fi)"
                maxLength={16}
                className="flex-1 min-w-0 min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-xs font-mono uppercase text-slate-900 dark:text-slate-100 placeholder:normal-case placeholder:font-sans placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none"
              />
              <button
                type="submit"
                className="min-h-[38px] px-3.5 rounded-lg bg-slate-900 dark:bg-blue-600 text-white text-xs font-semibold hover:bg-blue-600 dark:hover:bg-blue-500 transition-colors cursor-pointer shrink-0"
              >
                Apply
              </button>
              {roomCode ? (
                <button
                  type="button"
                  onClick={() => {
                    setCodeDraft("");
                    applyRoomCode("");
                    setCodeEditorOpen(false);
                  }}
                  className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  Auto Wi-Fi
                </button>
              ) : null}
            </div>
          </form>
        ) : null}

        {inviteNotice ? (
          <div className="mt-3 rounded-xl border border-blue-200 dark:border-blue-800/80 bg-blue-50/70 dark:bg-blue-950/50 px-3 py-2 flex items-center justify-between gap-2 text-xs text-blue-900 dark:text-blue-200">
            <span>{inviteNotice}</span>
            <button
              type="button"
              onClick={dismissInviteNotice}
              aria-label="Dismiss invite notice"
              className="p-1 rounded-md hover:bg-blue-100 dark:hover:bg-blue-900/60 cursor-pointer shrink-0"
            >
              <X size={13} />
            </button>
          </div>
        ) : null}

        {error ? (
          <p className="mt-2 text-xs font-medium text-rose-600 dark:text-rose-400" role="alert">
            {error}
          </p>
        ) : null}
      </section>

      {/* Main 2-Column Discovery Radar + Instant Anonymous Chat Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left Column: Discovered Wi-Fi Devices + Web Bluetooth Scanner */}
        <section
          aria-label="Discovered nearby devices"
          className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden"
        >
          {/* Wi-Fi Radar Section */}
          <div className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Wifi size={16} className="text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-slate-950 dark:text-slate-50 truncate">
                  Nearby Devices
                </h3>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Sorted closest first · Signal &amp; approx. range
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
              {peers.length} found
            </span>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {/* Broadcast Same-Wi-Fi Room */}
            <button
              type="button"
              onClick={() => setActiveChannelId("broadcast")}
              className={`w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                activeChannelId === "broadcast"
                  ? "bg-blue-50/80 dark:bg-blue-950/40"
                  : "hover:bg-slate-50 dark:hover:bg-slate-800/60"
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                    activeChannelId === "broadcast"
                      ? "bg-blue-600 text-white"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                  }`}
                >
                  <Radio size={17} aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-950 dark:text-slate-50 truncate">
                    {roomCode ? `Channel ${roomCode}` : "Everyone on this Wi-Fi"}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    Instant anonymous group chat · {peers.length} nearby
                  </div>
                </div>
              </div>
              {unreadByChannel.broadcast ? (
                <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-blue-600 text-white text-[11px] font-mono tabular-nums font-bold flex items-center justify-center shrink-0">
                  {unreadByChannel.broadcast}
                </span>
              ) : null}
            </button>

            {/* Discovered Peer Devices */}
            {peers.length === 0 ? (
              <div className="px-4 py-6 text-center space-y-3">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Listening for nearby devices…
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed max-w-xs mx-auto">
                  Phones on the same Wi-Fi appear here once open. Want to say{" "}
                  <strong className="text-slate-700 dark:text-slate-200">&ldquo;Hi&rdquo;</strong>{" "}
                  to someone who doesn&apos;t have the app? Show your QR code or Quick Share an
                  instant browser chat invite.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setShareFeedback("");
                      setInviteModalOpen(true);
                    }}
                    disabled={!inviteUrl}
                    className="min-h-[40px] px-3.5 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-50 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <QrCode size={14} aria-hidden="true" />
                    Show QR / Send &ldquo;Hi&rdquo;
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleNativeShareHi()}
                    disabled={!inviteUrl}
                    className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    {canNativeShare ? (
                      <>
                        <Share2 size={14} aria-hidden="true" />
                        Quick Share / AirDrop
                      </>
                    ) : copiedLink ? (
                      <>
                        <Check
                          size={14}
                          className="text-emerald-600 dark:text-emerald-400"
                          aria-hidden="true"
                        />
                        Invite link copied
                      </>
                    ) : (
                      <>
                        <Copy size={14} aria-hidden="true" />
                        Copy &ldquo;Hi&rdquo; link
                      </>
                    )}
                  </button>
                </div>
              </div>
            ) : (
              peers.map((peer, index) => {
                const selected = activeChannelId === peer.deviceId;
                const unread = unreadByChannel[peer.deviceId] ?? 0;
                const isClosest = index === 0 && peers.length > 1;
                return (
                  <button
                    key={peer.deviceId}
                    type="button"
                    data-nearby-device-id={peer.deviceId}
                    onClick={() => setActiveChannelId(peer.deviceId)}
                    className={`w-full min-h-[64px] px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                      selected
                        ? "bg-blue-50/80 dark:bg-blue-950/40"
                        : "hover:bg-slate-50 dark:hover:bg-slate-800/60"
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                          selected
                            ? "bg-blue-600 text-white"
                            : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                        }`}
                      >
                        <DeviceTypeIcon type={peer.deviceType} size={17} />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-sm font-semibold text-slate-950 dark:text-slate-50 font-mono tabular-nums truncate">
                            {peer.deviceCode}
                          </span>
                          {isClosest ? (
                            <>
                              <span
                                aria-hidden="true"
                                className="text-slate-300 dark:text-slate-600 text-xs"
                              >
                                ·
                              </span>
                              <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap shrink-0">
                                Closest
                              </span>
                            </>
                          ) : null}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {peer.platformLabel} · {matchReasonLabel(peer.matchReason)}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <SignalStrengthIndicator
                        bars={peer.signalBars ?? 3}
                        proximityLabel={peer.proximityLabel ?? "Nearby"}
                        approxDistanceLabel={peer.approxDistanceLabel ?? "~15–30m"}
                      />
                      {unread > 0 ? (
                        <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-blue-600 text-white text-[11px] font-mono tabular-nums font-bold flex items-center justify-center">
                          {unread}
                        </span>
                      ) : null}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Real Web Bluetooth Hardware Scanner */}
          <div className="mt-auto border-t border-slate-200 dark:border-slate-800 px-4 py-3.5 bg-slate-50/60 dark:bg-slate-950/40 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-950 dark:text-slate-50">
                  <Bluetooth size={15} className="text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
                  <span>Bluetooth Scanner</span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Scan nearby Bluetooth hardware or match a shared beacon
                </p>
              </div>
              <button
                type="button"
                onClick={() => void scanBluetooth()}
                disabled={bluetoothScanning}
                className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-60 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Bluetooth size={13} aria-hidden="true" />
                {bluetoothScanning ? "Scanning…" : "Scan Bluetooth"}
              </button>
            </div>

            {linkedBluetoothBeacon ? (
              <div className="flex items-center justify-between gap-2 text-xs text-blue-700 dark:text-blue-300 bg-blue-50/80 dark:bg-blue-950/50 rounded-xl px-3 py-2">
                <span className="truncate">
                  Matching Bluetooth beacon: <strong>{linkedBluetoothBeacon}</strong>
                </span>
                <button
                  type="button"
                  onClick={clearBluetoothBeacon}
                  aria-label="Clear Bluetooth beacon"
                  className="p-1 rounded-md hover:bg-blue-100 dark:hover:bg-blue-900/60 cursor-pointer shrink-0"
                >
                  <X size={13} />
                </button>
              </div>
            ) : null}

            {bluetoothDevices.length > 0 ? (
              <ul className="divide-y divide-slate-200/70 dark:divide-slate-800">
                {bluetoothDevices.map((bt) => {
                  const isLinked =
                    linkedBluetoothBeacon.toLowerCase() === bt.name.toLowerCase();
                  return (
                    <li
                      key={bt.id}
                      className="py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {bt.name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Bluetooth · {bt.connected ? "Connected" : "In range"}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          isLinked
                            ? clearBluetoothBeacon()
                            : linkBluetoothBeacon(bt.name)
                        }
                        className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          isLinked
                            ? "bg-blue-600 text-white hover:bg-blue-700"
                            : "border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                        }`}
                      >
                        {isLinked ? "Beacon active" : "Match nearby"}
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : null}

            {bluetoothStatus ? (
              <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                {bluetoothStatus}
              </p>
            ) : !bluetoothSupported ? (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                Your browser doesn&apos;t expose Web Bluetooth directly; Same Wi-Fi discovery
                works automatically above.
              </p>
            ) : null}
          </div>
        </section>

        {/* Right Column: Instant Ephemeral Anonymous Chat */}
        <section
          aria-label="Anonymous device chat"
          className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col min-h-[460px] lg:min-h-[540px] overflow-hidden"
        >
          {/* Chat Header */}
          <div className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <MessageCircle
                  size={16}
                  className="text-blue-600 dark:text-blue-400 shrink-0"
                  aria-hidden="true"
                />
                <h3 className="text-sm font-bold text-slate-950 dark:text-slate-50 truncate">
                  {activeHeaderTitle}
                </h3>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {activeHeaderMeta}
              </p>
            </div>
            {isDirectChannel && activePeer ? (
              <SignalStrengthIndicator
                bars={activePeer.signalBars ?? 3}
                proximityLabel={activePeer.proximityLabel ?? "Nearby"}
                approxDistanceLabel={activePeer.approxDistanceLabel ?? "~15–30m"}
                compact
              />
            ) : (
              <span className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0 hidden sm:inline">
                Ephemeral · Clears on exit
              </span>
            )}
          </div>

          {/* Messages Feed */}
          <div
            ref={chatScrollRef}
            className="flex-1 overflow-y-auto px-4 py-4 space-y-3 bg-slate-50/40 dark:bg-slate-950/30"
          >
            {activeMessages.length === 0 ? (
              <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center px-4">
                <div className="w-11 h-11 rounded-2xl bg-blue-50 dark:bg-blue-950/70 text-blue-600 dark:text-blue-400 flex items-center justify-center mb-3">
                  <Shield size={20} aria-hidden="true" />
                </div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Start an anonymous nearby chat
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-sm leading-relaxed">
                  {isDirectChannel
                    ? `Send a direct message to ${activeHeaderTitle} with no username or profile. Messages exist only while both devices stay connected.`
                    : "Send a message to every nearby device scanning on this Wi-Fi network. No username, account, or history stored."}
                </p>
              </div>
            ) : (
              activeMessages.map((msg) => {
                const isMine = msg.fromDeviceId === selfDevice?.deviceId;
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isMine ? "items-end" : "items-start"}`}
                  >
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 mb-1 px-1">
                      <span className="font-mono font-medium">
                        {isMine ? `${selfCode} (You)` : msg.fromDeviceCode}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{msg.fromPlatformLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatMessageTime(msg.timestamp)}
                      </span>
                    </div>
                    <div
                      className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed break-words ${
                        isMine
                          ? "bg-blue-600 text-white rounded-br-md"
                          : "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-bl-md"
                      }`}
                    >
                      {msg.text}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Message Composer */}
          <form
            onSubmit={handleSend}
            className="p-3 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2"
          >
            {sendError ? (
              <p className="text-xs font-medium text-rose-600 dark:text-rose-400 px-1" role="alert">
                {sendError}
              </p>
            ) : null}
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  if (sendError) setSendError("");
                }}
                disabled={!isConnected || (isDirectChannel && !activePeer)}
                maxLength={500}
                placeholder={
                  isDirectChannel && !activePeer
                    ? "This device disconnected…"
                    : isDirectChannel
                    ? `Message ${activeHeaderTitle} anonymously…`
                    : "Message nearby devices on this Wi-Fi…"
                }
                aria-label="Anonymous device message"
                className="flex-1 min-w-0 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={
                  sending ||
                  !isConnected ||
                  !draft.trim() ||
                  (isDirectChannel && !activePeer)
                }
                aria-label="Send anonymous message"
                className="min-h-[44px] px-4 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Send size={15} aria-hidden="true" />
                <span>Send</span>
              </button>
            </div>
          </form>
        </section>
      </div>
      {/* Zero-Install "Send Hi" QR & Native Nearby Share Modal */}
      {inviteModalOpen ? (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 dark:bg-black/75 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Send Hi without app install"
          onClick={() => setInviteModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-950 dark:text-slate-50">
                  Say &ldquo;Hi&rdquo; — No App Needed
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                  Phones block silent popups when no app is open. Let someone scan this QR with
                  their camera or tap via Quick Share / AirDrop to open your anonymous chat
                  straight in their browser.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInviteModalOpen(false)}
                aria-label="Close invite dialog"
                className="w-8 h-8 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Scannable QR Code on crisp white quiet-zone card */}
            <div className="flex flex-col items-center justify-center py-2">
              {qrDataUrl ? (
                <div className="p-3 rounded-2xl bg-white border border-slate-200 shadow-xs">
                  <img
                    src={qrDataUrl}
                    alt={`QR code to start anonymous chat with ${selfCode}`}
                    width={196}
                    height={196}
                    className="w-[196px] h-[196px] block"
                  />
                </div>
              ) : (
                <div className="w-[220px] h-[220px] rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 flex items-center justify-center text-xs text-slate-500">
                  Generating QR code…
                </div>
              )}
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {selfCode} · Works on Wi-Fi or 4G/5G · No download
              </p>
            </div>

            {/* Customizable Instant Opener Greeting */}
            <div className="space-y-1.5">
              <label
                htmlFor="instant-hi-greeting"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Instant &ldquo;Hi&rdquo; greeting they see on open
              </label>
              <input
                id="instant-hi-greeting"
                type="text"
                value={inviteGreeting}
                onChange={(e) => updateInviteGreeting(e.target.value)}
                maxLength={200}
                placeholder="Hi! Want to chat anonymously nearby?"
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            {/* Share / Copy Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void handleNativeShareHi()}
                disabled={!inviteUrl}
                className="min-h-[44px] px-4 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-50 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Share2 size={15} aria-hidden="true" />
                {canNativeShare ? "Quick Share / AirDrop" : "Share Invite Link"}
              </button>
              <button
                type="button"
                onClick={() => void handleCopyShareLink()}
                disabled={!inviteUrl}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                {copiedLink ? (
                  <>
                    <Check
                      size={15}
                      className="text-emerald-600 dark:text-emerald-400"
                      aria-hidden="true"
                    />
                    Copied!
                  </>
                ) : (
                  <>
                    <Copy size={15} aria-hidden="true" />
                    Copy &ldquo;Hi&rdquo; Link
                  </>
                )}
              </button>
            </div>

            {shareFeedback ? (
              <p className="text-xs text-emerald-700 dark:text-emerald-400 text-center font-medium">
                {shareFeedback}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

// Standalone Zero-Username Nearby Devices Screen (accessible directly from landing without GPS or profile)
export function NearbyDevicesScreen({
  initialInviteToken,
  onBackToLanding,
  onOpenCampusMap,
}: Readonly<{
  initialInviteToken?: string;
  onBackToLanding: () => void;
  onOpenCampusMap: () => void;
}>) {
  return (
    <div className="min-h-screen bg-[#f6f8fc] dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-10 transition-colors">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 h-14 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={onBackToLanding}
            className="text-lg font-bold tracking-tight text-slate-950 dark:text-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            CampusRadius
          </button>

          <nav
            className="hidden md:flex items-center gap-7 text-sm font-medium"
            aria-label="Primary navigation"
          >
            <span className="py-1 whitespace-nowrap shrink-0 text-blue-600 dark:text-blue-400 border-b-2 border-blue-600 dark:border-blue-400 font-semibold">
              Nearby Devices
            </span>
            <button
              type="button"
              onClick={onOpenCampusMap}
              className="py-1 whitespace-nowrap shrink-0 text-slate-600 dark:text-slate-300 border-b-2 border-transparent hover:text-slate-950 dark:hover:text-white transition-colors cursor-pointer"
            >
              Campus Map
            </button>
            <button
              type="button"
              onClick={onBackToLanding}
              className="py-1 whitespace-nowrap shrink-0 text-slate-600 dark:text-slate-300 border-b-2 border-transparent hover:text-slate-950 dark:hover:text-white transition-colors cursor-pointer"
            >
              Start Screen
            </button>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={onOpenCampusMap}
              className="min-h-[38px] px-4 rounded-xl bg-blue-600 text-white text-xs sm:text-sm font-semibold hover:bg-blue-700 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Campus Map
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-950 dark:text-slate-50 text-balance">
              Nearby Devices — Instant Anonymous Chat
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              Find phones and laptops on your Wi-Fi or via Bluetooth, or send a zero-install QR
              / Quick Share &ldquo;Hi&rdquo; to chat immediately in any browser.
            </p>
          </div>
        </div>

        <NearbyDevicesPanel
          active
          initialInviteToken={initialInviteToken}
          showThemeToggleInToolbar
        />
      </main>
    </div>
  );
}
