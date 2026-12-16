import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { isLocalOnlyMode, resolvePublicWebOrigin, resolveSocketUrl } from "../utils/apiConfig";
import { computeDeviceSignalEstimate } from "../utils/deviceSignal";
import type {
  BluetoothScannedDevice,
  Coordinates,
  DeviceFormFactor,
  NearbyDeviceMessage,
  NearbyDevicePeer,
  NearbyDeviceSelf,
} from "../types";

interface WebBluetoothDeviceLike {
  id?: string;
  name?: string;
  gatt?: {
    connected?: boolean;
  };
}

interface WebBluetoothNavigator extends Navigator {
  bluetooth?: {
    requestDevice: (options: {
      acceptAllDevices?: boolean;
      optionalServices?: string[];
    }) => Promise<WebBluetoothDeviceLike>;
    getAvailability?: () => Promise<boolean>;
  };
}

function detectAnonymousDeviceProfile(): {
  deviceType: DeviceFormFactor;
  platformLabel: string;
} {
  if (typeof navigator === "undefined") {
    return { deviceType: "laptop", platformLabel: "Web Device" };
  }

  const ua = navigator.userAgent || "";
  const isIPad =
    /iPad/i.test(ua) ||
    (/Macintosh/i.test(ua) &&
      typeof navigator.maxTouchPoints === "number" &&
      navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const isMobile = /Mobile|iPhone|iPod/i.test(ua) || (isAndroid && /Mobile/i.test(ua));
  const isTablet = isIPad || (isAndroid && !/Mobile/i.test(ua)) || /Tablet/i.test(ua);

  let deviceType: DeviceFormFactor = "laptop";
  if (isTablet) {
    deviceType = "tablet";
  } else if (isMobile) {
    deviceType = "phone";
  } else if (/Windows|Linux/i.test(ua) && !/Mac/i.test(ua)) {
    deviceType = "desktop";
  }

  let osLabel = "Device";
  if (/iPhone|iPod/i.test(ua)) osLabel = "iPhone";
  else if (isIPad) osLabel = "iPad";
  else if (isAndroid) osLabel = "Android";
  else if (/Mac OS X|Macintosh/i.test(ua)) osLabel = "Mac";
  else if (/Windows/i.test(ua)) osLabel = "Windows";
  else if (/CrOS/i.test(ua)) osLabel = "Chromebook";
  else if (/Linux/i.test(ua)) osLabel = "Linux";

  let browserLabel = "Browser";
  if (/Edg\//i.test(ua)) browserLabel = "Edge";
  else if (/OPR\//i.test(ua)) browserLabel = "Opera";
  else if (/Firefox/i.test(ua)) browserLabel = "Firefox";
  else if (/Chrome|CriOS/i.test(ua)) browserLabel = "Chrome";
  else if (/Safari/i.test(ua)) browserLabel = "Safari";

  return {
    deviceType,
    platformLabel: `${osLabel} · ${browserLabel}`,
  };
}

function isWebBluetoothSupported(): boolean {
  if (typeof navigator === "undefined") return false;
  const nav = navigator as WebBluetoothNavigator;
  return Boolean(nav.bluetooth && typeof nav.bluetooth.requestDevice === "function");
}

function resolveSocketBaseUrl(): string | undefined {
  return resolveSocketUrl();
}

const LOCAL_DEVICE_CHANNEL = "campusradius_nearby_devices_local_v1";
const LOCAL_COLORS = ["Cyan", "Amber", "Cobalt", "Mint", "Coral", "Indigo"];
const LOCAL_ANIMALS = ["Fox", "Owl", "Lynx", "Hawk", "Otter", "Crane"];

function createLocalDeviceSelf(
  profile: { deviceType: DeviceFormFactor; platformLabel: string },
  bluetoothReady: boolean,
  roomCode: string,
  beacon: string,
  greeting: string
): NearbyDeviceSelf {
  const id = `local_${Math.random().toString(36).slice(2, 10)}`;
  const color = LOCAL_COLORS[Math.floor(Math.random() * LOCAL_COLORS.length)];
  const animal = LOCAL_ANIMALS[Math.floor(Math.random() * LOCAL_ANIMALS.length)];
  return {
    deviceId: id,
    deviceCode: `${color} ${animal}`,
    deviceType: profile.deviceType,
    platformLabel: `${profile.platformLabel} · Local`,
    bluetoothReady,
    bluetoothBeaconLabel: beacon || undefined,
    roomCode: roomCode || undefined,
    inviteToken: `local_${Math.random().toString(36).slice(2, 12)}`,
    inviteGreeting: greeting,
    joinedAt: new Date().toISOString(),
  };
}

export function useNearbyDevices(
  enabled: boolean,
  initialInviteToken?: string,
  coords?: Coordinates | null
) {
  const localProfile = useMemo(() => detectAnonymousDeviceProfile(), []);
  const bluetoothSupported = useMemo(() => isWebBluetoothSupported(), []);
  const canNativeShare = useMemo(
    () => typeof navigator !== "undefined" && typeof navigator.share === "function",
    []
  );

  const [isConnected, setIsConnected] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [selfDevice, setSelfDevice] = useState<NearbyDeviceSelf | null>(null);
  const [peers, setPeers] = useState<NearbyDevicePeer[]>([]);
  const [activeChannelId, setActiveChannelId] = useState<string>("broadcast");
  const [messagesByChannel, setMessagesByChannel] = useState<
    Record<string, NearbyDeviceMessage[]>
  >({});
  const [unreadByChannel, setUnreadByChannel] = useState<Record<string, number>>({});
  const [roomCode, setRoomCodeState] = useState("");
  const [inviteGreeting, setInviteGreetingState] = useState(
    "Hi! Want to chat anonymously nearby?"
  );
  const [inviteNotice, setInviteNotice] = useState("");
  const [bluetoothDevices, setBluetoothDevices] = useState<BluetoothScannedDevice[]>([]);
  const [linkedBluetoothBeacon, setLinkedBluetoothBeacon] = useState<string>("");
  const [bluetoothScanning, setBluetoothScanning] = useState(false);
  const [bluetoothStatus, setBluetoothStatus] = useState<string>("");
  const [error, setError] = useState<string>("");

  const socketRef = useRef<Socket | null>(null);
  const selfDeviceIdRef = useRef<string>("");
  const activeChannelRef = useRef<string>(activeChannelId);
  const roomCodeRef = useRef<string>(roomCode);
  const beaconRef = useRef<string>(linkedBluetoothBeacon);
  const greetingRef = useRef<string>(inviteGreeting);
  const coordsRef = useRef<Coordinates | null | undefined>(coords);
  const rttRef = useRef<number | undefined>(undefined);
  const pendingInviteTokenRef = useRef<string | undefined>(
    initialInviteToken?.trim() || undefined
  );

  useEffect(() => {
    activeChannelRef.current = activeChannelId;
    setUnreadByChannel((prev) => {
      if (!prev[activeChannelId]) return prev;
      const next = { ...prev };
      delete next[activeChannelId];
      return next;
    });
  }, [activeChannelId]);

  useEffect(() => {
    roomCodeRef.current = roomCode;
  }, [roomCode]);

  useEffect(() => {
    beaconRef.current = linkedBluetoothBeacon;
  }, [linkedBluetoothBeacon]);

  useEffect(() => {
    greetingRef.current = inviteGreeting;
  }, [inviteGreeting]);

  const measureAndReportTelemetry = useCallback(() => {
    const socket = socketRef.current;
    if (!socket || !socket.connected) return;
    const started = performance.now();
    socket.emit("nearby-devices:ping", () => {
      const measuredRtt = Math.max(1, Math.round(performance.now() - started));
      rttRef.current = measuredRtt;
      const currentCoords = coordsRef.current;
      socket.emit(
        "nearby-devices:telemetry",
        {
          rttMs: measuredRtt,
          ...(currentCoords
            ? {
                latitude: currentCoords.latitude,
                longitude: currentCoords.longitude,
              }
            : {}),
        },
        (resp?: { ok?: boolean; peers?: NearbyDevicePeer[] }) => {
          if (resp?.ok && Array.isArray(resp.peers)) {
            setPeers(resp.peers);
          }
        }
      );
    });
  }, []);

  useEffect(() => {
    coordsRef.current = coords;
    const socket = socketRef.current;
    if (socket?.connected && coords) {
      socket.emit("nearby-devices:telemetry", {
        ...(rttRef.current ? { rttMs: rttRef.current } : {}),
        latitude: coords.latitude,
        longitude: coords.longitude,
      });
    }
  }, [coords]);

  const emitAnnounce = useCallback(
    (options?: {
      rotateId?: boolean;
      overrideRoomCode?: string;
      overrideBeacon?: string;
    }) => {
      const socket = socketRef.current;
      if (!socket || !socket.connected) return;

      const nextRoomCode =
        options?.overrideRoomCode !== undefined
          ? options.overrideRoomCode
          : roomCodeRef.current;
      const nextBeacon =
        options?.overrideBeacon !== undefined
          ? options.overrideBeacon
          : beaconRef.current;
      const incomingInviteToken = options?.rotateId
        ? undefined
        : pendingInviteTokenRef.current;
      const currentCoords = coordsRef.current;

      setIsScanning(true);
      socket.emit(
        "nearby-devices:announce",
        {
          deviceType: localProfile.deviceType,
          platformLabel: localProfile.platformLabel,
          bluetoothReady: bluetoothSupported,
          bluetoothBeaconName: nextBeacon || undefined,
          roomCode: nextRoomCode || undefined,
          inviteToken: incomingInviteToken,
          inviteGreeting: greetingRef.current,
          ...(rttRef.current ? { rttMs: rttRef.current } : {}),
          ...(currentCoords
            ? {
                latitude: currentCoords.latitude,
                longitude: currentCoords.longitude,
              }
            : {}),
          rotateId: Boolean(options?.rotateId),
        },
        (resp?: {
          ok?: boolean;
          self?: NearbyDeviceSelf;
          peers?: NearbyDevicePeer[];
          joinedPeerId?: string;
          inviteExpired?: boolean;
          error?: string;
        }) => {
          setIsScanning(false);
          if (resp?.ok) {
            if (resp.self) {
              selfDeviceIdRef.current = resp.self.deviceId;
              setSelfDevice(resp.self);
              if (resp.self.inviteGreeting) {
                setInviteGreetingState(resp.self.inviteGreeting);
              }
            }
            if (Array.isArray(resp.peers)) {
              setPeers(resp.peers);
            }
            if (resp.joinedPeerId) {
              setActiveChannelId(resp.joinedPeerId);
              pendingInviteTokenRef.current = undefined;
              setInviteNotice("Connected directly via invite link—reply below with no username.");
            } else if (resp.inviteExpired) {
              pendingInviteTokenRef.current = undefined;
              setInviteNotice(
                "That invite session already closed. You can still discover nearby devices on this Wi-Fi."
              );
            }
            setError("");
          } else if (resp?.error) {
            setError(resp.error);
          }
        }
      );
    },
    [bluetoothSupported, localProfile.deviceType, localProfile.platformLabel]
  );

  const localBusRef = useRef<BroadcastChannel | null>(null);
  const localSelfRef = useRef<NearbyDeviceSelf | null>(null);

  useEffect(() => {
    if (!enabled) {
      if (socketRef.current) {
        socketRef.current.emit("nearby-devices:leave");
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      if (localBusRef.current) {
        try {
          if (selfDeviceIdRef.current) {
            localBusRef.current.postMessage({
              type: "leave",
              deviceId: selfDeviceIdRef.current,
            });
          }
          localBusRef.current.close();
        } catch {
          // Ignore
        }
        localBusRef.current = null;
      }
      setIsConnected(false);
      setIsScanning(false);
      return;
    }

    if (isLocalOnlyMode()) {
      const self = createLocalDeviceSelf(
        localProfile,
        bluetoothSupported,
        roomCodeRef.current,
        beaconRef.current,
        greetingRef.current
      );
      selfDeviceIdRef.current = self.deviceId;
      localSelfRef.current = self;
      setSelfDevice(self);
      setIsConnected(true);
      setIsScanning(false);
      setError("");

      if (typeof BroadcastChannel !== "undefined") {
        const ch = new BroadcastChannel(LOCAL_DEVICE_CHANNEL);
        localBusRef.current = ch;

        const announceSelf = () => {
          if (!localSelfRef.current) return;
          ch.postMessage({
            type: "announce",
            device: localSelfRef.current,
            coords: coordsRef.current ?? null,
          });
        };

        const handleLocalMsg = (ev: MessageEvent) => {
          const data = ev.data;
          if (!data || typeof data !== "object") return;
          if (data.type === "announce" && data.device?.deviceId && data.device.deviceId !== selfDeviceIdRef.current) {
            const peerSelf = data.device as NearbyDeviceSelf;
            const matchReason =
              peerSelf.roomCode && peerSelf.roomCode === roomCodeRef.current
                ? ("nearby_code" as const)
                : ("same_wifi" as const);
            const estimate = computeDeviceSignalEstimate({
              matchReason,
              sameWifi: true,
              viewerRttMs: 4,
              peerRttMs: 4,
            });
            const peerEntry: NearbyDevicePeer = {
              deviceId: peerSelf.deviceId,
              deviceCode: peerSelf.deviceCode,
              deviceType: peerSelf.deviceType,
              platformLabel: peerSelf.platformLabel,
              bluetoothReady: peerSelf.bluetoothReady,
              hasBluetoothBeacon: Boolean(peerSelf.bluetoothBeaconLabel),
              matchReason,
              joinedAt: peerSelf.joinedAt || new Date().toISOString(),
              ...estimate,
            };
            setPeers((prev) => [
              peerEntry,
              ...prev.filter((p) => p.deviceId !== peerEntry.deviceId),
            ]);
            if (!data.isReply) {
              ch.postMessage({
                type: "announce",
                device: localSelfRef.current,
                coords: coordsRef.current ?? null,
                isReply: true,
              });
            }
          } else if (data.type === "leave" && typeof data.deviceId === "string") {
            setPeers((prev) => prev.filter((p) => p.deviceId !== data.deviceId));
          } else if (data.type === "chat" && data.message?.id) {
            const msg = data.message as NearbyDeviceMessage;
            const myId = selfDeviceIdRef.current;
            if (msg.scope === "direct" && msg.toDeviceId !== myId && msg.fromDeviceId !== myId) {
              return;
            }
            const channelKey =
              msg.scope === "broadcast"
                ? "broadcast"
                : msg.fromDeviceId === myId
                ? msg.toDeviceId
                : msg.fromDeviceId;
            setMessagesByChannel((prev) => {
              const existing = prev[channelKey] ?? [];
              if (existing.some((item) => item.id === msg.id)) return prev;
              return { ...prev, [channelKey]: [...existing, msg].slice(-120) };
            });
            if (msg.fromDeviceId !== myId && activeChannelRef.current !== channelKey) {
              setUnreadByChannel((prev) => ({
                ...prev,
                [channelKey]: (prev[channelKey] ?? 0) + 1,
              }));
            }
          }
        };

        ch.addEventListener("message", handleLocalMsg);
        announceSelf();

        return () => {
          try {
            ch.postMessage({ type: "leave", deviceId: selfDeviceIdRef.current });
            ch.removeEventListener("message", handleLocalMsg);
            ch.close();
          } catch {
            // Ignore
          }
          localBusRef.current = null;
        };
      }
      return;
    }

    const socketBase = resolveSocketBaseUrl();
    const socket = socketBase
      ? io(socketBase, { transports: ["websocket", "polling"] })
      : io({ transports: ["websocket", "polling"] });

    socketRef.current = socket;

    const handleConnect = () => {
      setIsConnected(true);
      setError("");
      emitAnnounce();
      measureAndReportTelemetry();
    };

    const telemetryInterval = window.setInterval(() => {
      measureAndReportTelemetry();
    }, 15_000);

    const handleDisconnect = () => {
      setIsConnected(false);
    };

    const handleSelf = (self: NearbyDeviceSelf) => {
      if (!self?.deviceId) return;
      selfDeviceIdRef.current = self.deviceId;
      setSelfDevice(self);
    };

    const handlePeers = (nextPeers: NearbyDevicePeer[]) => {
      if (!Array.isArray(nextPeers)) return;
      setPeers(nextPeers);
    };

    const handleChatMessage = (msg: NearbyDeviceMessage) => {
      if (!msg?.id) return;
      const myId = selfDeviceIdRef.current;
      const channelKey =
        msg.scope === "broadcast"
          ? "broadcast"
          : msg.fromDeviceId === myId
          ? msg.toDeviceId
          : msg.fromDeviceId;

      setMessagesByChannel((prev) => {
        const existing = prev[channelKey] ?? [];
        if (existing.some((item) => item.id === msg.id)) {
          return prev;
        }
        return {
          ...prev,
          [channelKey]: [...existing, msg].slice(-120),
        };
      });

      if (msg.fromDeviceId !== myId && activeChannelRef.current !== channelKey) {
        setUnreadByChannel((prev) => ({
          ...prev,
          [channelKey]: (prev[channelKey] ?? 0) + 1,
        }));
      }
    };

    socket.on("connect", handleConnect);
    socket.on("disconnect", handleDisconnect);
    socket.on("nearby-devices:self", handleSelf);
    socket.on("nearby-devices:peers", handlePeers);
    socket.on("nearby-devices:chat:message", handleChatMessage);

    if (socket.connected) {
      handleConnect();
    }

    return () => {
      window.clearInterval(telemetryInterval);
      socket.emit("nearby-devices:leave");
      socket.off("connect", handleConnect);
      socket.off("disconnect", handleDisconnect);
      socket.off("nearby-devices:self", handleSelf);
      socket.off("nearby-devices:peers", handlePeers);
      socket.off("nearby-devices:chat:message", handleChatMessage);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [enabled, emitAnnounce, measureAndReportTelemetry]);

  const scanNow = useCallback(() => {
    if (isLocalOnlyMode()) {
      if (localBusRef.current && localSelfRef.current) {
        localBusRef.current.postMessage({
          type: "announce",
          device: localSelfRef.current,
          coords: coordsRef.current ?? null,
        });
      }
      setError("");
      return;
    }
    const socket = socketRef.current;
    if (!socket || !socket.connected) {
      setError("Connecting to nearby radar...");
      return;
    }
    setIsScanning(true);
    measureAndReportTelemetry();
    socket.emit(
      "nearby-devices:scan",
      (resp?: { ok?: boolean; peers?: NearbyDevicePeer[]; error?: string }) => {
        setIsScanning(false);
        if (resp?.ok && Array.isArray(resp.peers)) {
          setPeers(resp.peers);
          setError("");
        } else {
          emitAnnounce();
        }
      }
    );
  }, [emitAnnounce, measureAndReportTelemetry]);

  const rotateDeviceId = useCallback(() => {
    setMessagesByChannel({});
    setUnreadByChannel({});
    setActiveChannelId("broadcast");
    if (isLocalOnlyMode()) {
      const nextSelf = createLocalDeviceSelf(
        localProfile,
        bluetoothSupported,
        roomCodeRef.current,
        beaconRef.current,
        greetingRef.current
      );
      selfDeviceIdRef.current = nextSelf.deviceId;
      localSelfRef.current = nextSelf;
      setSelfDevice(nextSelf);
      if (localBusRef.current) {
        localBusRef.current.postMessage({
          type: "announce",
          device: nextSelf,
          coords: coordsRef.current ?? null,
        });
      }
      return;
    }
    emitAnnounce({ rotateId: true });
  }, [bluetoothSupported, emitAnnounce, localProfile]);

  const applyRoomCode = useCallback(
    (nextCode: string) => {
      const normalized = nextCode
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, "")
        .slice(0, 16);
      setRoomCodeState(normalized);
      roomCodeRef.current = normalized;
      emitAnnounce({ overrideRoomCode: normalized });
    },
    [emitAnnounce]
  );

  const linkBluetoothBeacon = useCallback(
    (deviceName: string) => {
      const cleaned = deviceName.trim().slice(0, 48);
      setLinkedBluetoothBeacon(cleaned);
      beaconRef.current = cleaned;
      emitAnnounce({ overrideBeacon: cleaned });
    },
    [emitAnnounce]
  );

  const clearBluetoothBeacon = useCallback(() => {
    setLinkedBluetoothBeacon("");
    beaconRef.current = "";
    emitAnnounce({ overrideBeacon: "" });
  }, [emitAnnounce]);

  const scanBluetooth = useCallback(async () => {
    if (!bluetoothSupported) {
      setBluetoothStatus(
        "Web Bluetooth is available in Chrome, Edge, or Android Chrome (outside embedded frames). Same Wi-Fi discovery works in every browser."
      );
      return;
    }

    const nav = navigator as WebBluetoothNavigator;
    setBluetoothScanning(true);
    setBluetoothStatus("");

    try {
      const device = await nav.bluetooth!.requestDevice({
        acceptAllDevices: true,
      });
      const safeId =
        typeof device?.id === "string" && device.id.trim()
          ? device.id.trim()
          : `bt_${Date.now()}`;
      const safeName =
        typeof device?.name === "string" && device.name.trim()
          ? device.name.trim()
          : "Unnamed Bluetooth Device";

      const entry: BluetoothScannedDevice = {
        id: safeId,
        name: safeName,
        connected: Boolean(device?.gatt?.connected),
        scannedAt: new Date().toISOString(),
      };

      setBluetoothDevices((prev) => {
        const filtered = prev.filter((item) => item.id !== entry.id);
        return [entry, ...filtered].slice(0, 12);
      });
      setBluetoothStatus(`Found "${safeName}" via Bluetooth.`);
    } catch (err: unknown) {
      const name = err instanceof Error ? err.name : "";
      const message = err instanceof Error ? err.message : "";
      if (name === "NotFoundError") {
        setBluetoothStatus("Bluetooth scan cancelled. Tap Scan Bluetooth anytime to try again.");
      } else if (
        name === "SecurityError" ||
        /permissions policy|disallowed/i.test(message)
      ) {
        setBluetoothStatus(
          "Bluetooth scanning is blocked inside an embedded preview frame. Open in a full browser tab (Chrome/Edge/Android) for Bluetooth, or use Same Wi-Fi discovery right here."
        );
      } else {
        setBluetoothStatus(
          "Could not start Bluetooth scan. Make sure Bluetooth is turned on and try again."
        );
      }
    } finally {
      setBluetoothScanning(false);
    }
  }, [bluetoothSupported]);

  const sendMessage = useCallback(
    async (
      targetDeviceId: string,
      text: string
    ): Promise<{ ok: boolean; error?: string }> => {
      const trimmed = text.trim();
      if (!trimmed) {
        return { ok: false, error: "Type a message first." };
      }

      if (isLocalOnlyMode()) {
        const self = localSelfRef.current;
        if (!self) return { ok: false, error: "Local device initializing..." };
        const scope = targetDeviceId === "broadcast" ? "broadcast" : "direct";
        const msg: NearbyDeviceMessage = {
          id: `local_msg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          fromDeviceId: self.deviceId,
          fromDeviceCode: self.deviceCode,
          fromDeviceType: self.deviceType,
          fromPlatformLabel: self.platformLabel,
          toDeviceId: targetDeviceId,
          scope,
          text: trimmed,
          timestamp: new Date().toISOString(),
        };
        const channelKey = scope === "broadcast" ? "broadcast" : targetDeviceId;
        setMessagesByChannel((prev) => ({
          ...prev,
          [channelKey]: [...(prev[channelKey] ?? []), msg].slice(-120),
        }));
        if (localBusRef.current) {
          localBusRef.current.postMessage({ type: "chat", message: msg });
        }
        setError("");
        return { ok: true };
      }

      const socket = socketRef.current;
      if (!socket || !socket.connected) {
        return { ok: false, error: "Reconnecting to nearby radar..." };
      }

      return new Promise((resolve) => {
        socket.emit(
          "nearby-devices:chat:send",
          { targetDeviceId, text: trimmed },
          (resp?: { ok?: boolean; message?: NearbyDeviceMessage; error?: string }) => {
            if (resp?.ok) {
              setError("");
              resolve({ ok: true });
            } else {
              const errMsg = resp?.error || "Could not send message.";
              setError(errMsg);
              resolve({ ok: false, error: errMsg });
            }
          }
        );
      });
    },
    []
  );

  const inviteUrl = useMemo(() => {
    if (typeof window === "undefined" || !selfDevice?.inviteToken) return "";
    const shareOrigin = resolvePublicWebOrigin();
    const base = shareOrigin || window.location.origin;
    const pathname =
      shareOrigin && shareOrigin !== window.location.origin ? "/" : window.location.pathname;
    const url = new URL(base + pathname);
    url.searchParams.set("hi", selfDevice.inviteToken);
    return url.toString();
  }, [selfDevice?.inviteToken]);

  const updateInviteGreeting = useCallback((nextGreeting: string) => {
    const trimmed = nextGreeting.slice(0, 200);
    setInviteGreetingState(trimmed);
    greetingRef.current = trimmed;
    const socket = socketRef.current;
    if (!socket || !socket.connected) return;
    socket.emit("nearby-devices:update-greeting", { greeting: trimmed });
  }, []);

  const shareInviteNative = useCallback(async (): Promise<
    "shared" | "cancelled" | "unsupported"
  > => {
    if (!canNativeShare || !inviteUrl) return "unsupported";
    try {
      await navigator.share({
        title: "Say Hi — Anonymous Nearby Chat",
        text: inviteGreeting.trim() || "Hi! Tap to chat anonymously with me nearby (no app needed).",
        url: inviteUrl,
      });
      return "shared";
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return "cancelled";
      }
      return "unsupported";
    }
  }, [canNativeShare, inviteGreeting, inviteUrl]);

  const totalUnread = useMemo(
    () => Object.values(unreadByChannel).reduce((sum, count) => sum + count, 0),
    [unreadByChannel]
  );

  return {
    isConnected,
    isScanning,
    selfDevice,
    peers,
    activeChannelId,
    setActiveChannelId,
    messagesByChannel,
    unreadByChannel,
    totalUnread,
    roomCode,
    applyRoomCode,
    inviteUrl,
    inviteGreeting,
    inviteNotice,
    dismissInviteNotice: () => setInviteNotice(""),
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
  };
}
