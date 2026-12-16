import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  Check,
  Copy,
  Download,
  FileUp,
  QrCode,
  Radio,
  ScanLine,
  Share2,
  Wifi,
  X,
} from "lucide-react";
import type { CampusMediaItem } from "../types";
import {
  CRDROP_EXTENSION,
  createP2PReceiverSession,
  createP2PSenderSession,
  formatBytes,
  isWebRtcSupported,
  packCampusDropBlob,
  shareCampusDropNative,
  triggerBlobDownload,
  unpackCampusDropFile,
  type P2PReceiverSession,
  type P2PSenderSession,
  type P2PTransferPhase,
  type UnpackedCampusDrop,
} from "../services/p2pMediaTransfer";

type TransferMethod = "drop_file" | "wifi_beam";

interface BarcodeDetectorLike {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
}

function getBarcodeDetectorConstructor(): (new (opts: { formats: string[] }) => BarcodeDetectorLike) | null {
  if (typeof window === "undefined") return null;
  const ctor = (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector;
  return typeof ctor === "function"
    ? (ctor as new (opts: { formats: string[] }) => BarcodeDetectorLike)
    : null;
}

export interface LocalMediaTransferModalProps {
  mode: "send" | "receive";
  item?: CampusMediaItem | null;
  onClose: () => void;
  onImportDrop: (drop: UnpackedCampusDrop) => Promise<CampusMediaItem>;
}

export function LocalMediaTransferModal({
  mode,
  item,
  onClose,
  onImportDrop,
}: Readonly<LocalMediaTransferModalProps>) {
  const [method, setMethod] = useState<TransferMethod>("drop_file");
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Serverless WebRTC P2P state
  const [phase, setPhase] = useState<P2PTransferPhase>("preparing");
  const [phaseText, setPhaseText] = useState("");
  const [progressBytes, setProgressBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState(0);

  const [offerCode, setOfferCode] = useState("");
  const [offerQrUrl, setOfferQrUrl] = useState("");
  const [answerInput, setAnswerInput] = useState("");

  const [incomingOfferInput, setIncomingOfferInput] = useState("");
  const [answerCode, setAnswerCode] = useState("");
  const [answerQrUrl, setAnswerQrUrl] = useState("");

  // Optional live camera QR scanner (for Chrome/Android WebView with BarcodeDetector)
  const [scannerTarget, setScannerTarget] = useState<"offer" | "answer" | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scannerStreamRef = useRef<MediaStream | null>(null);
  const scannerRafRef = useRef<number | null>(null);

  const senderSessionRef = useRef<P2PSenderSession | null>(null);
  const receiverSessionRef = useRef<P2PReceiverSession | null>(null);

  const canScanQrWithCamera =
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    Boolean(getBarcodeDetectorConstructor());

  const stopCameraScanner = () => {
    if (scannerRafRef.current !== null) {
      window.cancelAnimationFrame(scannerRafRef.current);
      scannerRafRef.current = null;
    }
    if (scannerStreamRef.current) {
      for (const track of scannerStreamRef.current.getTracks()) {
        track.stop();
      }
      scannerStreamRef.current = null;
    }
    setScannerTarget(null);
  };

  useEffect(() => {
    return () => {
      stopCameraScanner();
      senderSessionRef.current?.cancel();
      receiverSessionRef.current?.cancel();
    };
  }, []);

  // Generate QR code whenever Offer or Answer code updates
  useEffect(() => {
    const targetCode = mode === "send" ? offerCode : answerCode;
    if (!targetCode) {
      if (mode === "send") setOfferQrUrl("");
      else setAnswerQrUrl("");
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(targetCode, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: "L",
      color: { dark: "#0f172a", light: "#ffffff" },
    })
      .then((url) => {
        if (cancelled) return;
        if (mode === "send") setOfferQrUrl(url);
        else setAnswerQrUrl(url);
      })
      .catch(() => {
        if (cancelled) return;
        if (mode === "send") setOfferQrUrl("");
        else setAnswerQrUrl("");
      });
    return () => {
      cancelled = true;
    };
  }, [answerCode, mode, offerCode]);

  // Auto-initialize Sender WebRTC offer when switching to Direct Wi-Fi Beam in send mode
  useEffect(() => {
    if (mode !== "send" || method !== "wifi_beam" || !item) return;
    if (senderSessionRef.current) return;

    let cancelled = false;
    setErrorMessage("");
    setStatusMessage("");
    setPhase("preparing");
    setPhaseText("Preparing direct Wi-Fi pairing code…");

    void createP2PSenderSession(item, {
      onPhase: (nextPhase, msg) => {
        if (cancelled) return;
        setPhase(nextPhase);
        setPhaseText(msg);
      },
      onProgress: (sent, total) => {
        if (cancelled) return;
        setProgressBytes(sent);
        setTotalBytes(total);
      },
      onError: (msg) => {
        if (cancelled) return;
        setErrorMessage(msg);
      },
    })
      .then((session) => {
        if (cancelled) {
          session.cancel();
          return;
        }
        senderSessionRef.current = session;
        setOfferCode(session.offerCode);
        setTotalBytes(session.totalBytes);
      })
      .catch((err) => {
        if (cancelled) return;
        setPhase("error");
        setErrorMessage(
          err instanceof Error ? err.message : "Could not start Direct Wi-Fi Beam."
        );
      });

    return () => {
      cancelled = true;
    };
  }, [item, method, mode]);

  const startCameraScanner = async (target: "offer" | "answer") => {
    const DetectorCtor = getBarcodeDetectorConstructor();
    if (!DetectorCtor || !navigator.mediaDevices?.getUserMedia) {
      setErrorMessage("Camera QR scanning is not supported on this browser — paste the code instead.");
      return;
    }
    setErrorMessage("");
    setScannerTarget(target);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      scannerStreamRef.current = stream;
      const detector = new DetectorCtor({ formats: ["qr_code"] });

      window.setTimeout(() => {
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        void video.play().catch(() => {});

        const scanFrame = () => {
          const v = videoRef.current;
          if (!v || !scannerStreamRef.current) return;
          if (v.readyState >= 2) {
            void detector
              .detect(v)
              .then((codes) => {
                const value = codes.find((c) => c.rawValue)?.rawValue?.trim();
                if (value && (value.startsWith("CRZ:") || value.startsWith("CR1:"))) {
                  if (target === "offer") {
                    setIncomingOfferInput(value);
                  } else {
                    setAnswerInput(value);
                  }
                  stopCameraScanner();
                  return;
                }
                scannerRafRef.current = window.requestAnimationFrame(scanFrame);
              })
              .catch(() => {
                scannerRafRef.current = window.requestAnimationFrame(scanFrame);
              });
          } else {
            scannerRafRef.current = window.requestAnimationFrame(scanFrame);
          }
        };
        scannerRafRef.current = window.requestAnimationFrame(scanFrame);
      }, 60);
    } catch {
      stopCameraScanner();
      setErrorMessage("Camera access denied. Copy and paste the pairing code instead.");
    }
  };

  const handleCopyCode = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      setErrorMessage("Could not copy automatically — select the text and copy manually.");
    }
  };

  const handleNativeDropShare = async () => {
    if (!item || busy) return;
    setBusy(true);
    setErrorMessage("");
    setStatusMessage("");
    try {
      const result = await shareCampusDropNative(item);
      setStatusMessage(
        result.method === "shared"
          ? `Shared ${result.fileName} (${formatBytes(result.byteLength)}). Open it via Receive on the other phone.`
          : `Saved ${result.fileName} (${formatBytes(result.byteLength)}). Send it via Quick Share, AirDrop, Bluetooth, or USB.`
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setStatusMessage("Share sheet closed.");
      } else {
        setErrorMessage(err instanceof Error ? err.message : "Could not export drop package.");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadDropOnly = async () => {
    if (!item || busy) return;
    setBusy(true);
    setErrorMessage("");
    setStatusMessage("");
    try {
      const { blob, fileName, byteLength } = await packCampusDropBlob(item);
      triggerBlobDownload(blob, fileName);
      setStatusMessage(
        `Saved ${fileName} (${formatBytes(byteLength)}) to your device. Share it offline and tap Receive on the other phone.`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Could not create .crdrop file.");
    } finally {
      setBusy(false);
    }
  };

  const handleImportFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setBusy(true);
    setErrorMessage("");
    setStatusMessage("");
    try {
      if (file.name.toLowerCase().endsWith(CRDROP_EXTENSION)) {
        const drop = await unpackCampusDropFile(file);
        const imported = await onImportDrop(drop);
        setStatusMessage(
          `Loaded "${imported.spotLabel}" by ${imported.author} straight into your offline feed.`
        );
      } else if (file.type.startsWith("image/") || file.type.startsWith("video/")) {
        const isVideo = file.type.startsWith("video/");
        const imported = await onImportDrop({
          kind: isVideo ? "reel" : "photo",
          author: "Nearby Friend",
          isAnonymous: true,
          caption: file.name.replace(/\.[^.]+$/, ""),
          spotLabel: "Received Offline",
          mediaMime: file.type,
          latitude: 17.385,
          longitude: 78.4867,
          createdAt: new Date().toISOString(),
          primaryBlob: file,
          slideBlobs: [],
        });
        setStatusMessage(`Loaded ${imported.kind} straight into your offline storage.`);
      } else {
        setErrorMessage("Please select a .crdrop package, photo, or video file.");
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Could not import this file.");
    } finally {
      setBusy(false);
    }
  };

  const handleConnectSenderWithAnswer = async () => {
    const session = senderSessionRef.current;
    if (!session || !answerInput.trim()) return;
    setErrorMessage("");
    setBusy(true);
    try {
      await session.acceptAnswer(answerInput.trim());
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Invalid reply code.");
    } finally {
      setBusy(false);
    }
  };

  const handleReceiverStartPairing = async () => {
    if (!incomingOfferInput.trim() || busy) return;
    setErrorMessage("");
    setStatusMessage("");
    setBusy(true);
    receiverSessionRef.current?.cancel();
    receiverSessionRef.current = null;

    try {
      const session = await createP2PReceiverSession(incomingOfferInput.trim(), {
        onPhase: (nextPhase, msg) => {
          setPhase(nextPhase);
          setPhaseText(msg);
        },
        onProgress: (received, total) => {
          setProgressBytes(received);
          setTotalBytes(total);
        },
        onReceivedDrop: async (drop) => {
          const saved = await onImportDrop(drop);
          setStatusMessage(
            `Received "${saved.spotLabel}" from ${saved.author} and saved offline.`
          );
        },
        onError: (msg) => {
          setErrorMessage(msg);
        },
      });
      receiverSessionRef.current = session;
      setAnswerCode(session.answerCode);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Invalid sender pairing code.");
    } finally {
      setBusy(false);
    }
  };

  const percent =
    totalBytes > 0 ? Math.min(100, Math.round((progressBytes / totalBytes) * 100)) : 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/55 dark:bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={mode === "send" ? "Share media offline" : "Receive media offline"}
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 max-h-[92vh] overflow-y-auto shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {mode === "send" ? "Send Photo / Video Locally" : "Receive Photo / Video Locally"}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Zero server · Transfers directly device-to-device and saves to IndexedDB
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close offline transfer dialog"
            className="min-h-[44px] min-w-[44px] -mr-2 -mt-1 rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Interactive Transfer Method Tabs */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => {
                setMethod("drop_file");
                setErrorMessage("");
              }}
              className={`min-h-[42px] px-3 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                method === "drop_file"
                  ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              }`}
            >
              <Share2 size={14} aria-hidden="true" />
              Quick Share / AirDrop
            </button>
            <button
              type="button"
              onClick={() => {
                setMethod("wifi_beam");
                setErrorMessage("");
              }}
              className={`min-h-[42px] px-3 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                method === "wifi_beam"
                  ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              }`}
            >
              <Wifi size={14} aria-hidden="true" />
              Direct Wi-Fi Beam
            </button>
          </div>

          {/* Selected item context in send mode */}
          {mode === "send" && item ? (
            <div className="flex items-center justify-between gap-3 py-2 border-b border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
              <div className="min-w-0">
                <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {item.spotLabel}
                </p>
                <p className="text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {item.kind === "reel" ? "Campus Reel" : "Campus Photo"} · {item.author}
                  {totalBytes > 0 ? ` · ${formatBytes(totalBytes)}` : ""}
                </p>
              </div>
              <span className="text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0">
                Binary local file
              </span>
            </div>
          ) : null}

          {/* METHOD 1: QUICK SHARE / AIRDROP .crdrop PACKAGE */}
          {method === "drop_file" ? (
            mode === "send" ? (
              <div className="space-y-3">
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Packs this {item?.kind === "reel" ? "video reel" : "photo"} with its campus spot
                  and caption into a single compact{" "}
                  <span className="font-mono text-slate-900 dark:text-slate-100">.crdrop</span>{" "}
                  file. Send it over Android Quick Share, iOS AirDrop, Bluetooth, or USB — no
                  internet or server needed.
                </p>

                <button
                  type="button"
                  disabled={busy || !item}
                  onClick={() => void handleNativeDropShare()}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Share2 size={16} aria-hidden="true" />
                  {busy ? "Packing media…" : "Share via Quick Share / AirDrop"}
                </button>

                <button
                  type="button"
                  disabled={busy || !item}
                  onClick={() => void handleDownloadDropOnly()}
                  className="w-full min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-semibold hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Download size={15} aria-hidden="true" />
                  Save .crdrop File to Device
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Import a{" "}
                  <span className="font-mono text-slate-900 dark:text-slate-100">.crdrop</span>{" "}
                  package (or any photo/video received via Quick Share, AirDrop, or Bluetooth) to
                  load it straight into your offline feed.
                </p>

                <label className="block rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-700 hover:border-blue-500 dark:hover:border-blue-400 bg-slate-50 dark:bg-slate-800/60 p-6 text-center cursor-pointer transition-colors">
                  <input
                    type="file"
                    accept=".crdrop,application/octet-stream,image/*,video/mp4,video/webm,video/quicktime"
                    onChange={(e) => void handleImportFileChange(e)}
                    disabled={busy}
                    className="hidden"
                  />
                  <FileUp
                    size={28}
                    className="mx-auto text-blue-600 dark:text-blue-400 mb-2"
                    aria-hidden="true"
                  />
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {busy ? "Loading into IndexedDB…" : "Tap to pick received .crdrop, photo, or video"}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Stored natively as binary media on this device · Up to 60 MB
                  </p>
                </label>
              </div>
            )
          ) : null}

          {/* METHOD 2: SERVERLESS WEBRTC DIRECT WI-FI BEAM */}
          {method === "wifi_beam" ? (
            !isWebRtcSupported() ? (
              <p className="text-xs text-amber-700 dark:text-amber-300 leading-relaxed">
                This browser does not support WebRTC DataChannels. Switch to Quick Share / AirDrop
                above to transfer files offline.
              </p>
            ) : mode === "send" ? (
              <div className="space-y-4">
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Streams the photo or video directly phone-to-phone over your shared Wi-Fi or
                  personal hotspot with zero server.
                </p>

                {/* Step 1: Offer QR & Code */}
                <div className="space-y-2.5">
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    01. Receiver opens Receive → Direct Wi-Fi Beam and scans or pastes this code
                  </p>

                  {offerQrUrl ? (
                    <div className="flex flex-col items-center py-1">
                      <div className="p-2.5 rounded-2xl bg-white border border-slate-200">
                        <img
                          src={offerQrUrl}
                          alt="Direct Wi-Fi Beam sender pairing QR code"
                          width={188}
                          height={188}
                          className="w-[188px] h-[188px] block"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                      <Radio size={20} className="mx-auto mb-1.5 animate-pulse" aria-hidden="true" />
                      {phaseText || "Generating local WebRTC pairing code…"}
                    </div>
                  )}

                  {offerCode ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        value={offerCode}
                        aria-label="Sender pairing code"
                        className="flex-1 min-w-0 min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-xs font-mono text-slate-700 dark:text-slate-200"
                      />
                      <button
                        type="button"
                        onClick={() => void handleCopyCode(offerCode, "offer")}
                        className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                      >
                        {copiedKey === "offer" ? (
                          <>
                            <Check size={14} className="text-emerald-600" aria-hidden="true" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy size={14} aria-hidden="true" />
                            Copy
                          </>
                        )}
                      </button>
                    </div>
                  ) : null}
                </div>

                {/* Step 2: Paste or Scan Receiver Answer */}
                {offerCode && phase !== "transferring" && phase !== "completed" ? (
                  <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="p2p-answer-input"
                        className="text-xs font-semibold text-slate-900 dark:text-slate-100"
                      >
                        02. Paste or scan Receiver&apos;s reply code
                      </label>
                      {canScanQrWithCamera ? (
                        <button
                          type="button"
                          onClick={() => void startCameraScanner("answer")}
                          className="text-xs font-semibold text-blue-600 dark:text-blue-400 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ScanLine size={14} aria-hidden="true" />
                          Scan QR
                        </button>
                      ) : null}
                    </div>
                    <textarea
                      id="p2p-answer-input"
                      rows={2}
                      value={answerInput}
                      onChange={(e) => setAnswerInput(e.target.value)}
                      placeholder="Paste CRZ:... reply code from the receiving phone"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:font-sans placeholder:text-slate-400 focus:border-blue-600 focus:outline-none resize-none"
                    />
                    <button
                      type="button"
                      disabled={busy || !answerInput.trim()}
                      onClick={() => void handleConnectSenderWithAnswer()}
                      className="w-full min-h-[44px] rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <Wifi size={15} aria-hidden="true" />
                      Connect &amp; Stream Media
                    </button>
                  </div>
                ) : null}
              </div>
            ) : (
              /* Receiver WebRTC flow */
              <div className="space-y-4">
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Receive a photo or video directly from a nearby phone over shared Wi-Fi or hotspot
                  with zero server.
                </p>

                {!answerCode ? (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="p2p-offer-input"
                        className="text-xs font-semibold text-slate-900 dark:text-slate-100"
                      >
                        01. Scan or paste Sender&apos;s pairing code
                      </label>
                      {canScanQrWithCamera ? (
                        <button
                          type="button"
                          onClick={() => void startCameraScanner("offer")}
                          className="text-xs font-semibold text-blue-600 dark:text-blue-400 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ScanLine size={14} aria-hidden="true" />
                          Scan QR
                        </button>
                      ) : null}
                    </div>
                    <textarea
                      id="p2p-offer-input"
                      rows={3}
                      value={incomingOfferInput}
                      onChange={(e) => setIncomingOfferInput(e.target.value)}
                      placeholder="Paste CRZ:... pairing code from the sender's phone"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:font-sans placeholder:text-slate-400 focus:border-blue-600 focus:outline-none resize-none"
                    />
                    <button
                      type="button"
                      disabled={busy || !incomingOfferInput.trim()}
                      onClick={() => void handleReceiverStartPairing()}
                      className="w-full min-h-[44px] rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <QrCode size={15} aria-hidden="true" />
                      {busy ? "Creating reply…" : "Generate Reply QR Code"}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      02. Let Sender scan or paste this reply code to start transfer
                    </p>
                    {answerQrUrl ? (
                      <div className="flex flex-col items-center py-1">
                        <div className="p-2.5 rounded-2xl bg-white border border-slate-200">
                          <img
                            src={answerQrUrl}
                            alt="Direct Wi-Fi Beam receiver reply QR code"
                            width={188}
                            height={188}
                            className="w-[188px] h-[188px] block"
                          />
                        </div>
                      </div>
                    ) : null}
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        value={answerCode}
                        aria-label="Receiver reply code"
                        className="flex-1 min-w-0 min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-xs font-mono text-slate-700 dark:text-slate-200"
                      />
                      <button
                        type="button"
                        onClick={() => void handleCopyCode(answerCode, "answer")}
                        className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                      >
                        {copiedKey === "answer" ? (
                          <>
                            <Check size={14} className="text-emerald-600" aria-hidden="true" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy size={14} aria-hidden="true" />
                            Copy
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )
          ) : null}

          {/* Live Camera QR Scanner Preview */}
          {scannerTarget ? (
            <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-black relative">
              <video
                ref={videoRef}
                muted
                playsInline
                className="w-full h-48 object-cover"
              />
              <button
                type="button"
                onClick={stopCameraScanner}
                className="absolute top-2 right-2 min-h-[36px] px-3 rounded-lg bg-black/70 text-white text-xs font-semibold cursor-pointer"
              >
                Stop Camera
              </button>
            </div>
          ) : null}

          {/* Direct WebRTC Progress Bar */}
          {method === "wifi_beam" && (phase === "transferring" || phase === "completed") ? (
            <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-200">
                <span className="font-medium">{phaseText}</span>
                <span className="font-mono tabular-nums font-semibold">
                  {percent}% · {formatBytes(progressBytes)} / {formatBytes(totalBytes)}
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-blue-600 dark:bg-blue-500 transition-[width] duration-150"
                  style={{ width: `${percent}%` }}
                />
              </div>
            </div>
          ) : null}

          {statusMessage ? (
            <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400 leading-relaxed">
              {statusMessage}
            </p>
          ) : null}

          {errorMessage ? (
            <p
              className="text-xs font-medium text-rose-600 dark:text-rose-400 leading-relaxed"
              role="alert"
            >
              {errorMessage}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
