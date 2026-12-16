import type { CampusMediaItem, MediaKind, ReelFilter } from "../types";
import { resolveAnyMediaToBlob } from "./offlineStorage";

export const CRDROP_MAGIC = "CRDROP01";
export const CRDROP_EXTENSION = ".crdrop";
export const MAX_DROP_BYTES = 60 * 1024 * 1024; // 60 MB local binary cap
const WEBRTC_CHUNK_SIZE = 32 * 1024; // 32 KB per SCTP chunk
const WEBRTC_MAX_BUFFERED = 512 * 1024; // 512 KB backpressure ceiling

interface DropAttachmentManifest {
  role: "primary" | "slide";
  mime: string;
  byteLength: number;
}

interface DropFileManifest {
  version: 1;
  exportedAt: string;
  item: {
    id?: string;
    kind: MediaKind;
    author: string;
    isAnonymous: boolean;
    caption: string;
    spotLabel: string;
    mediaMime?: string;
    reelFilter?: ReelFilter;
    soundMood?: string;
    visualPreset?: CampusMediaItem["visualPreset"];
    latitude: number;
    longitude: number;
    createdAt: string;
  };
  attachments: DropAttachmentManifest[];
}

export interface UnpackedCampusDrop {
  originalId?: string;
  kind: MediaKind;
  author: string;
  isAnonymous: boolean;
  caption: string;
  spotLabel: string;
  mediaMime?: string;
  reelFilter?: ReelFilter;
  soundMood?: string;
  visualPreset?: CampusMediaItem["visualPreset"];
  latitude: number;
  longitude: number;
  createdAt: string;
  primaryBlob?: Blob;
  slideBlobs: Blob[];
}

function isAllowedMediaMime(mime: string): boolean {
  const clean = mime.trim().toLowerCase();
  return clean.startsWith("image/") || clean.startsWith("video/");
}

function sanitizeFileName(raw: string): string {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return clean || "campus-drop";
}

async function readBlobAsArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === "function") {
    return blob.arrayBuffer();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read media bytes"));
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.readAsArrayBuffer(blob);
  });
}

/**
 * Packs any CampusMediaItem (image, video reel, or multi-photo slideshow reel)
 * into a compact binary `.crdrop` container with zero Base64 bloat.
 *
 * Binary layout:
 * [0..7]   ASCII magic "CRDROP01"
 * [8..11]  uint32 big-endian metadata JSON byte length
 * [12..12+metaLen-1] UTF-8 JSON manifest
 * [12+metaLen..]     Concatenated raw binary attachment payloads
 */
export async function packCampusDropBlob(
  item: CampusMediaItem
): Promise<{ blob: Blob; fileName: string; byteLength: number }> {
  const attachmentBlobs: Blob[] = [];
  const attachments: DropAttachmentManifest[] = [];

  if (item.mediaUrl) {
    const primaryBlob = await resolveAnyMediaToBlob(item.mediaUrl);
    if (primaryBlob && primaryBlob.size > 0) {
      const mime = primaryBlob.type || item.mediaMime || "application/octet-stream";
      attachmentBlobs.push(primaryBlob);
      attachments.push({
        role: "primary",
        mime,
        byteLength: primaryBlob.size,
      });
    }
  }

  if (Array.isArray(item.slideUrls) && item.slideUrls.length > 0) {
    for (const slideUrl of item.slideUrls) {
      const slideBlob = await resolveAnyMediaToBlob(slideUrl);
      if (slideBlob && slideBlob.size > 0) {
        const mime = slideBlob.type || "image/jpeg";
        attachmentBlobs.push(slideBlob);
        attachments.push({
          role: "slide",
          mime,
          byteLength: slideBlob.size,
        });
      }
    }
  }

  const manifest: DropFileManifest = {
    version: 1,
    exportedAt: new Date().toISOString(),
    item: {
      id: item.id,
      kind: item.kind,
      author: item.author.slice(0, 60),
      isAnonymous: Boolean(item.isAnonymous),
      caption: (item.caption || "").slice(0, 300),
      spotLabel: (item.spotLabel || "Campus Spot").slice(0, 80),
      mediaMime: item.mediaMime || attachments.find((a) => a.role === "primary")?.mime,
      reelFilter: item.reelFilter,
      soundMood: item.soundMood?.slice(0, 60),
      visualPreset: item.visualPreset,
      latitude: Number.isFinite(item.latitude) ? item.latitude : 17.385,
      longitude: Number.isFinite(item.longitude) ? item.longitude : 78.4867,
      createdAt: item.createdAt || new Date().toISOString(),
    },
    attachments,
  };

  const encoder = new TextEncoder();
  const magicBytes = encoder.encode(CRDROP_MAGIC);
  const metaBytes = encoder.encode(JSON.stringify(manifest));
  const lengthHeader = new Uint8Array(4);
  new DataView(lengthHeader.buffer).setUint32(0, metaBytes.byteLength, false);

  const blob = new Blob([magicBytes, lengthHeader, metaBytes, ...attachmentBlobs], {
    type: "application/octet-stream",
  });

  if (blob.size > MAX_DROP_BYTES) {
    throw new Error("Drop exceeds 60 MB offline transfer limit.");
  }

  const fileName = `campus-${item.kind}-${sanitizeFileName(item.spotLabel)}${CRDROP_EXTENSION}`;
  return { blob, fileName, byteLength: blob.size };
}

/**
 * Unpacks and validates a binary `.crdrop` buffer received via AirDrop, Quick Share,
 * Bluetooth, USB, or direct WebRTC peer-to-peer transfer.
 */
export function unpackCampusDropBuffer(buffer: ArrayBuffer): UnpackedCampusDrop {
  if (buffer.byteLength < 12 || buffer.byteLength > MAX_DROP_BYTES) {
    throw new Error("Invalid or oversized CampusRadius drop file.");
  }

  const bytes = new Uint8Array(buffer);
  const decoder = new TextDecoder();
  const magic = decoder.decode(bytes.subarray(0, 8));
  if (magic !== CRDROP_MAGIC) {
    throw new Error("This file is not a valid CampusRadius (.crdrop) package.");
  }

  const metaLen = new DataView(buffer).getUint32(8, false);
  if (metaLen === 0 || 12 + metaLen > buffer.byteLength) {
    throw new Error("Corrupted CampusRadius drop metadata.");
  }

  const manifestJson = decoder.decode(bytes.subarray(12, 12 + metaLen));
  let manifest: DropFileManifest;
  try {
    manifest = JSON.parse(manifestJson) as DropFileManifest;
  } catch {
    throw new Error("Could not parse CampusRadius drop metadata.");
  }

  if (manifest.version !== 1 || !manifest.item) {
    throw new Error("Unsupported CampusRadius drop version.");
  }

  const kind: MediaKind = manifest.item.kind === "reel" ? "reel" : "photo";
  let offset = 12 + metaLen;
  let primaryBlob: Blob | undefined;
  const slideBlobs: Blob[] = [];

  for (const att of manifest.attachments ?? []) {
    if (!att || typeof att.byteLength !== "number" || att.byteLength < 0) {
      throw new Error("Invalid attachment manifest in drop file.");
    }
    if (offset + att.byteLength > buffer.byteLength) {
      throw new Error("Truncated media attachment inside drop file.");
    }
    const mime =
      typeof att.mime === "string" && isAllowedMediaMime(att.mime)
        ? att.mime
        : kind === "reel"
          ? "video/mp4"
          : "image/jpeg";

    const slice = bytes.slice(offset, offset + att.byteLength);
    offset += att.byteLength;
    const blob = new Blob([slice], { type: mime });
    if (att.role === "primary" && !primaryBlob) {
      primaryBlob = blob;
    } else if (att.role === "slide") {
      slideBlobs.push(blob);
    }
  }

  const allowedFilters: ReelFilter[] = ["natural", "golden", "film", "noir"];
  const reelFilter =
    manifest.item.reelFilter && allowedFilters.includes(manifest.item.reelFilter)
      ? manifest.item.reelFilter
      : undefined;

  return {
    originalId: typeof manifest.item.id === "string" ? manifest.item.id.slice(0, 64) : undefined,
    kind,
    author: String(manifest.item.author || "Nearby Student").trim().slice(0, 60) || "Nearby Student",
    isAnonymous: Boolean(manifest.item.isAnonymous),
    caption: String(manifest.item.caption || "").trim().slice(0, 300),
    spotLabel: String(manifest.item.spotLabel || "Campus Spot").trim().slice(0, 80) || "Campus Spot",
    mediaMime:
      manifest.item.mediaMime && isAllowedMediaMime(manifest.item.mediaMime)
        ? manifest.item.mediaMime
        : primaryBlob?.type,
    reelFilter,
    soundMood:
      typeof manifest.item.soundMood === "string"
        ? manifest.item.soundMood.trim().slice(0, 60)
        : undefined,
    visualPreset: manifest.item.visualPreset,
    latitude:
      typeof manifest.item.latitude === "number" && Number.isFinite(manifest.item.latitude)
        ? manifest.item.latitude
        : 17.385,
    longitude:
      typeof manifest.item.longitude === "number" && Number.isFinite(manifest.item.longitude)
        ? manifest.item.longitude
        : 78.4867,
    createdAt:
      typeof manifest.item.createdAt === "string" && !Number.isNaN(Date.parse(manifest.item.createdAt))
        ? manifest.item.createdAt
        : new Date().toISOString(),
    primaryBlob,
    slideBlobs,
  };
}

export async function unpackCampusDropFile(file: File): Promise<UnpackedCampusDrop> {
  if (file.size > MAX_DROP_BYTES) {
    throw new Error("File is larger than the 60 MB local transfer limit.");
  }
  const buffer = await readBlobAsArrayBuffer(file);
  return unpackCampusDropBuffer(buffer);
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Shares a `.crdrop` package using the device's native Quick Share / AirDrop / Bluetooth
 * share sheet when supported, falling back cleanly to a direct file download.
 */
export async function shareCampusDropNative(
  item: CampusMediaItem
): Promise<{ method: "shared" | "downloaded"; fileName: string; byteLength: number }> {
  const { blob, fileName, byteLength } = await packCampusDropBlob(item);

  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      const dropFile = new File([blob], fileName, { type: "application/octet-stream" });
      const canShareFiles =
        typeof navigator.canShare === "function" && navigator.canShare({ files: [dropFile] });

      if (canShareFiles) {
        await navigator.share({
          title: `CampusRadius ${item.kind === "reel" ? "Reel" : "Photo"} · ${item.spotLabel}`,
          text: item.caption || `Open this ${fileName} inside CampusRadius to load it offline.`,
          files: [dropFile],
        });
        return { method: "shared", fileName, byteLength };
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        throw err;
      }
      // Fall through to file download if native file share rejects
    }
  }

  triggerBlobDownload(blob, fileName);
  return { method: "downloaded", fileName, byteLength };
}

// ─── Serverless WebRTC Direct P2P Transfer (Zero Signaling Server) ─────────

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + "=".repeat(padLen));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function compressBytes(input: Uint8Array): Promise<{ prefix: "CRZ:" | "CR1:"; bytes: Uint8Array }> {
  if (typeof CompressionStream === "undefined") {
    return { prefix: "CR1:", bytes: input };
  }
  try {
    const stream = new CompressionStream("deflate-raw");
    const writer = stream.writable.getWriter();
    await writer.write(new Uint8Array(input));
    await writer.close();
    const compressed = new Uint8Array(await new Response(stream.readable).arrayBuffer());
    if (compressed.byteLength < input.byteLength) {
      return { prefix: "CRZ:", bytes: compressed };
    }
  } catch {
    // Fallback to raw payload
  }
  return { prefix: "CR1:", bytes: input };
}

async function decompressBytes(prefix: "CRZ:" | "CR1:", input: Uint8Array): Promise<Uint8Array> {
  if (prefix === "CR1:") return input;
  if (typeof DecompressionStream === "undefined") {
    throw new Error("This browser cannot decode compressed WebRTC codes.");
  }
  const stream = new DecompressionStream("deflate-raw");
  const writer = stream.writable.getWriter();
  await writer.write(new Uint8Array(input));
  await writer.close();
  return new Uint8Array(await new Response(stream.readable).arrayBuffer());
}

/**
 * Encodes a WebRTC Offer or Answer SDP into a compact QR/copy-friendly token
 * so two phones can pair without any signaling server.
 */
export async function encodeSignalPacket(desc: RTCSessionDescriptionInit): Promise<string> {
  const payload = JSON.stringify({
    t: desc.type === "answer" ? "a" : "o",
    s: desc.sdp ?? "",
  });
  const raw = new TextEncoder().encode(payload);
  const { prefix, bytes } = await compressBytes(raw);
  return `${prefix}${bytesToBase64Url(bytes)}`;
}

export async function decodeSignalPacket(rawCode: string): Promise<RTCSessionDescriptionInit> {
  const trimmed = rawCode.trim();
  let prefix: "CRZ:" | "CR1:";
  let body: string;

  if (trimmed.startsWith("CRZ:")) {
    prefix = "CRZ:";
    body = trimmed.slice(4);
  } else if (trimmed.startsWith("CR1:")) {
    prefix = "CR1:";
    body = trimmed.slice(4);
  } else {
    throw new Error("Invalid pairing code. Make sure you copied the full code starting with CRZ: or CR1:.");
  }

  const decodedBytes = await decompressBytes(prefix, base64UrlToBytes(body));
  const parsed = JSON.parse(new TextDecoder().decode(decodedBytes)) as {
    t?: string;
    s?: string;
  };
  if ((parsed.t !== "o" && parsed.t !== "a") || typeof parsed.s !== "string" || !parsed.s) {
    throw new Error("Pairing code is incomplete or corrupted.");
  }
  return {
    type: parsed.t === "a" ? "answer" : "offer",
    sdp: parsed.s,
  };
}

function waitForIceGathering(pc: RTCPeerConnection, timeoutMs = 2500): Promise<void> {
  if (pc.iceGatheringState === "complete") {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      pc.removeEventListener("icegatheringstatechange", onState);
      pc.removeEventListener("icecandidate", onCandidate);
      resolve();
    };
    const onState = () => {
      if (pc.iceGatheringState === "complete") finish();
    };
    const onCandidate = (event: RTCPeerConnectionIceEvent) => {
      if (event.candidate === null) finish();
    };
    pc.addEventListener("icegatheringstatechange", onState);
    pc.addEventListener("icecandidate", onCandidate);
    window.setTimeout(finish, timeoutMs);
  });
}

export type P2PTransferPhase =
  | "preparing"
  | "waiting_answer"
  | "waiting_connection"
  | "transferring"
  | "completed"
  | "error";

export interface P2PSenderCallbacks {
  onPhase: (phase: P2PTransferPhase, message: string) => void;
  onProgress: (sentBytes: number, totalBytes: number) => void;
  onError: (message: string) => void;
}

export interface P2PSenderSession {
  offerCode: string;
  totalBytes: number;
  fileName: string;
  acceptAnswer: (answerCode: string) => Promise<void>;
  cancel: () => void;
}

export function isWebRtcSupported(): boolean {
  return typeof RTCPeerConnection !== "undefined";
}

/**
 * Starts a zero-server WebRTC DataChannel sender session over local Wi-Fi / Hotspot LAN.
 * Streams the packed `.crdrop` binary image or video directly to the peer device.
 */
export async function createP2PSenderSession(
  item: CampusMediaItem,
  callbacks: P2PSenderCallbacks
): Promise<P2PSenderSession> {
  if (!isWebRtcSupported()) {
    throw new Error("Direct Wi-Fi Beam (WebRTC) is not supported on this browser. Use Quick Share / AirDrop instead.");
  }

  callbacks.onPhase("preparing", "Packing media for direct peer transfer…");
  const { blob, fileName, byteLength } = await packCampusDropBlob(item);
  const payloadBuffer = await readBlobAsArrayBuffer(blob);

  // Empty iceServers keeps discovery strictly local over LAN / Wi-Fi / personal hotspot (zero external servers)
  const pc = new RTCPeerConnection({ iceServers: [] });
  const channel = pc.createDataChannel("campusradius-media", { ordered: true });
  channel.binaryType = "arraybuffer";
  let closed = false;

  const cleanup = () => {
    if (closed) return;
    closed = true;
    try {
      channel.close();
    } catch {
      // Ignore
    }
    try {
      pc.close();
    } catch {
      // Ignore
    }
  };

  channel.onopen = () => {
    void (async () => {
      try {
        callbacks.onPhase("transferring", "Connected directly over local Wi-Fi — streaming media…");
        channel.send(
          JSON.stringify({
            type: "meta",
            fileName,
            totalBytes: byteLength,
          })
        );

        let offset = 0;
        while (offset < payloadBuffer.byteLength && !closed) {
          while (channel.bufferedAmount > WEBRTC_MAX_BUFFERED && !closed) {
            await new Promise((r) => window.setTimeout(r, 15));
          }
          if (closed || channel.readyState !== "open") break;
          const end = Math.min(offset + WEBRTC_CHUNK_SIZE, payloadBuffer.byteLength);
          channel.send(payloadBuffer.slice(offset, end));
          offset = end;
          callbacks.onProgress(offset, byteLength);
        }

        if (!closed && channel.readyState === "open") {
          channel.send(JSON.stringify({ type: "done" }));
          callbacks.onPhase("completed", "Delivered directly to the nearby phone!");
        }
      } catch (err) {
        callbacks.onPhase("error", "Direct transfer interrupted.");
        callbacks.onError(err instanceof Error ? err.message : "Transfer failed.");
      }
    })();
  };

  pc.oniceconnectionstatechange = () => {
    if (pc.iceConnectionState === "failed" && !closed) {
      callbacks.onPhase("error", "Could not connect directly.");
      callbacks.onError(
        "Both devices must be on the same Wi-Fi or personal hotspot. Otherwise use Quick Share / AirDrop."
      );
    }
  };

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  await waitForIceGathering(pc);

  if (!pc.localDescription) {
    cleanup();
    throw new Error("Could not build local WebRTC pairing code.");
  }

  const offerCode = await encodeSignalPacket(pc.localDescription);
  callbacks.onPhase("waiting_answer", "Show this QR or send this code to the receiving phone.");

  return {
    offerCode,
    totalBytes: byteLength,
    fileName,
    acceptAnswer: async (answerCode: string) => {
      const answerDesc = await decodeSignalPacket(answerCode);
      if (answerDesc.type !== "answer") {
        throw new Error("That looks like a Sender offer code. Paste the Receiver's reply code instead.");
      }
      callbacks.onPhase("waiting_connection", "Establishing direct peer link…");
      await pc.setRemoteDescription(answerDesc);
    },
    cancel: cleanup,
  };
}

export interface P2PReceiverCallbacks {
  onPhase: (phase: P2PTransferPhase, message: string) => void;
  onProgress: (receivedBytes: number, totalBytes: number) => void;
  onReceivedDrop: (drop: UnpackedCampusDrop) => Promise<void> | void;
  onError: (message: string) => void;
}

export interface P2PReceiverSession {
  answerCode: string;
  cancel: () => void;
}

/**
 * Joins a zero-server WebRTC DataChannel sender session using the sender's Offer code,
 * returning an Answer code for the sender and streaming incoming binary media directly into memory.
 */
export async function createP2PReceiverSession(
  offerCode: string,
  callbacks: P2PReceiverCallbacks
): Promise<P2PReceiverSession> {
  if (!isWebRtcSupported()) {
    throw new Error("Direct Wi-Fi Beam (WebRTC) is not supported on this browser. Use Import Drop instead.");
  }

  const offerDesc = await decodeSignalPacket(offerCode);
  if (offerDesc.type !== "offer") {
    throw new Error("Please enter the Sender's pairing code first.");
  }

  callbacks.onPhase("preparing", "Generating your reply pairing code…");
  const pc = new RTCPeerConnection({ iceServers: [] });
  let closed = false;

  const cleanup = () => {
    if (closed) return;
    closed = true;
    try {
      pc.close();
    } catch {
      // Ignore
    }
  };

  pc.ondatachannel = (event) => {
    const channel = event.channel;
    channel.binaryType = "arraybuffer";
    let expectedBytes = 0;
    let receivedBytes = 0;
    const chunks: Uint8Array[] = [];

    channel.onopen = () => {
      callbacks.onPhase("transferring", "Connected directly — receiving media…");
    };

    channel.onmessage = (msgEvent) => {
      if (typeof msgEvent.data === "string") {
        try {
          const ctrl = JSON.parse(msgEvent.data) as {
            type?: string;
            totalBytes?: number;
          };
          if (ctrl.type === "meta" && typeof ctrl.totalBytes === "number") {
            expectedBytes = ctrl.totalBytes;
            callbacks.onProgress(0, expectedBytes);
          } else if (ctrl.type === "done") {
            void (async () => {
              try {
                const total = chunks.reduce((sum, c) => sum + c.byteLength, 0);
                const merged = new Uint8Array(total);
                let pos = 0;
                for (const c of chunks) {
                  merged.set(c, pos);
                  pos += c.byteLength;
                }
                const drop = unpackCampusDropBuffer(merged.buffer);
                await callbacks.onReceivedDrop(drop);
                callbacks.onPhase("completed", "Saved straight to your device's offline storage!");
                cleanup();
              } catch (err) {
                callbacks.onPhase("error", "Could not decode received media.");
                callbacks.onError(
                  err instanceof Error ? err.message : "Failed to save incoming media."
                );
              }
            })();
          }
        } catch {
          // Ignore malformed control messages
        }
        return;
      }

      if (msgEvent.data instanceof ArrayBuffer) {
        const chunk = new Uint8Array(msgEvent.data);
        chunks.push(chunk);
        receivedBytes += chunk.byteLength;
        callbacks.onProgress(receivedBytes, expectedBytes || receivedBytes);
      }
    };
  };

  pc.oniceconnectionstatechange = () => {
    if (pc.iceConnectionState === "failed" && !closed) {
      callbacks.onPhase("error", "Could not connect directly.");
      callbacks.onError(
        "Direct Wi-Fi link failed. Make sure both devices share the same Wi-Fi/hotspot, or import a .crdrop file."
      );
    }
  };

  await pc.setRemoteDescription(offerDesc);
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);
  await waitForIceGathering(pc);

  if (!pc.localDescription) {
    cleanup();
    throw new Error("Could not generate reply pairing code.");
  }

  const answerCode = await encodeSignalPacket(pc.localDescription);
  callbacks.onPhase(
    "waiting_connection",
    "Show this reply QR (or send the code) back to the sender to start transfer."
  );

  return {
    answerCode,
    cancel: cleanup,
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
