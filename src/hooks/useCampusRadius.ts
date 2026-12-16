import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { isLocalOnlyMode, resolveSocketUrl } from "../utils/apiConfig";
import {
  getHydratedOwnProfile,
  hydrateLocalEngine,
  localImportCampusMedia,
  saveOwnLocalProfile,
  subscribeLocalBus,
} from "../services/localEngine";
import type { UnpackedCampusDrop } from "../services/p2pMediaTransfer";
import {
  addMediaComment,
  blockPeer,
  fetchBlockedUsers,
  fetchCampusMedia,
  fetchDirectMessages,
  fetchDmThreads,
  fetchLoungeMessages,
  fetchNearbyUsers,
  fetchNotifications,
  getSessionToken,
  markNotificationsRead,
  markPresenceOffline,
  postDirectMessage,
  postLoungeMessage,
  sendChatMessage,
  toggleMediaLike,
  unblockPeer,
  updateLocation,
  uploadCampusMedia,
} from "../services/api";
import { loadAndRecordDailyStreak } from "../utils/dailyStreak";
import type {
  AppNotification,
  BlockedPeer,
  CampusMediaItem,
  ChatMessage,
  Coordinates,
  DailyStreakState,
  DirectMessage,
  DmThreadSummary,
  FavoriteUser,
  GenderOption,
  LoungeMessage,
  MediaKind,
  NearbyUser,
  ReelFilter,
  VibeOption,
} from "../types";

export type Screen = "permission" | "profile" | "main" | "devices";
export type MainTab = "radar" | "devices" | "chat" | "photos" | "reels";
type LocationMode = "real" | "demo";
type ViewMode = "list" | "map";
type ListTab = "nearby" | "favorites";

const PROFILE_KEY = "campusradius_web_profile";
const FAVORITES_KEY = "campusradius_web_favorites";
const BLOCKED_KEY = "campusradius_web_blocked_v1";
const UPDATE_INTERVAL_MS = 15000;
const DEMO_COORDS: Coordinates = {
  latitude: 17.385,
  longitude: 78.4867,
};

const ALIAS_WORDS = [
  "Wanderer",
  "Explorer",
  "Stargazer",
  "Drifter",
  "CampusGhost",
  "NightOwl",
  "Compass",
  "Spark",
];

function generateAnonymousAlias(): string {
  const word = ALIAS_WORDS[Math.floor(Math.random() * ALIAS_WORDS.length)];
  const num = Math.floor(100 + Math.random() * 899);
  return `${word} #${num}`;
}

function safeLocalStorageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeLocalStorageSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage failures in restricted contexts
  }
}

function createEphemeralAnonAlias(): string {
  return generateAnonymousAlias();
}

function loadSavedFavorites(): FavoriteUser[] {
  const raw = safeLocalStorageGet(FAVORITES_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is FavoriteUser =>
        Boolean(entry) &&
        typeof entry === "object" &&
        typeof entry.username === "string" &&
        entry.username.trim().length > 0
    );
  } catch {
    return [];
  }
}

function loadSavedBlockedForHandle(handle: string): BlockedPeer[] {
  const key = handle.trim().toLowerCase();
  if (!key) return [];
  const raw = safeLocalStorageGet(BLOCKED_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const list = parsed?.[key];
    if (!Array.isArray(list)) return [];
    return list.filter(
      (entry): entry is BlockedPeer =>
        Boolean(entry) &&
        typeof entry === "object" &&
        typeof (entry as BlockedPeer).username === "string" &&
        (entry as BlockedPeer).username.trim().length > 0
    );
  } catch {
    return [];
  }
}

function saveBlockedForHandle(handle: string, list: BlockedPeer[]): void {
  const key = handle.trim().toLowerCase();
  if (!key) return;
  let parsed: Record<string, BlockedPeer[]> = {};
  const raw = safeLocalStorageGet(BLOCKED_KEY);
  if (raw) {
    try {
      const existing = JSON.parse(raw);
      if (existing && typeof existing === "object" && !Array.isArray(existing)) {
        parsed = existing as Record<string, BlockedPeer[]>;
      }
    } catch {
      parsed = {};
    }
  }
  parsed[key] = list;
  safeLocalStorageSet(BLOCKED_KEY, JSON.stringify(parsed));
}

function geolocationErrorMessage(error: GeolocationPositionError): string {
  switch (error.code) {
    case error.PERMISSION_DENIED:
      return "Location permission denied. You can allow location access in your browser or use the demo campus.";
    case error.POSITION_UNAVAILABLE:
      return "Location unavailable. Your device could not determine your position.";
    case error.TIMEOUT:
      return "Location request timed out. Please try again or use the demo campus.";
    default:
      return "Unable to access location. Please try again.";
  }
}

export function useCampusRadiusController() {
  const [screen, setScreen] = useState<Screen>("permission");
  const [activeTab, setActiveTab] = useState<MainTab>("radar");
  const [username, setUsername] = useState("");
  const [anonAlias, setAnonAlias] = useState<string>(() => createEphemeralAnonAlias());
  const [isAnonymous, setIsAnonymous] = useState(true);
  const [bio, setBio] = useState("");
  const [activityTags, setActivityTags] = useState<string[]>(["Free to talk"]);
  const vibe: VibeOption = (activityTags[0] || "") as VibeOption;
  const setVibe = useCallback((next: VibeOption) => {
    setActivityTags(next ? [next] : []);
  }, []);
  const toggleActivityTag = useCallback((tag: string) => {
    setActivityTags((current) => {
      const exists = current.some((item) => item.toLowerCase() === tag.toLowerCase());
      if (exists) {
        return current.filter((item) => item.toLowerCase() !== tag.toLowerCase());
      }
      if (current.length >= 3) return current;
      return [...current, tag];
    });
  }, []);
  const [gender, setGender] = useState<GenderOption>("prefer_not_to_say");
  const [dailyStreak] = useState<DailyStreakState>(() => loadAndRecordDailyStreak());
  const [isVisible, setIsVisible] = useState(true);
  const [radius, setRadius] = useState(150);
  const [coords, setCoords] = useState<Coordinates | null>(null);
  const [isDemoMode, setIsDemoMode] = useState(false);
  const [nearbyUsers, setNearbyUsers] = useState<NearbyUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [permissionMessage, setPermissionMessage] = useState("");
  const [viewMode, setViewMode] = useState<ViewMode>("map");
  const [listTab, setListTab] = useState<ListTab>("nearby");
  const [favorites, setFavorites] = useState<FavoriteUser[]>(() => loadSavedFavorites());
  const [blockedUsers, setBlockedUsers] = useState<BlockedPeer[]>([]);

  // Live Anonymous Chat & One-Message Opener Threads state
  const [loungeMessages, setLoungeMessages] = useState<LoungeMessage[]>([]);
  const [activePeer, setActivePeer] = useState<NearbyUser | null>(null);
  const [directMessages, setDirectMessages] = useState<DirectMessage[]>([]);
  const [dmThreads, setDmThreads] = useState<DmThreadSummary[]>([]);

  // In-App & Browser Notifications state
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [browserNotifPermission, setBrowserNotifPermission] = useState<
    NotificationPermission | "unsupported"
  >(() =>
    typeof window !== "undefined" && "Notification" in window
      ? Notification.permission
      : "unsupported"
  );
  const notifiedIdsRef = useRef<Set<string>>(new Set());

  // Campus Photos & Reels state
  const [mediaItems, setMediaItems] = useState<CampusMediaItem[]>([]);
  const [selectedReelId, setSelectedReelId] = useState<string | null>(null);

  // Campus AI Assistant state
  const [chatOpen, setChatOpen] = useState(false);
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    {
      role: "assistant",
      content:
        "Hi! I can summarize who is nearby, explain Anonymous Mode and radius settings, or help you explore campus drops.",
    },
  ]);

  const [isTabVisible, setIsTabVisible] = useState(
    typeof document !== "undefined" ? document.visibilityState === "visible" : true
  );

  const intervalRef = useRef<ReturnType<typeof globalThis.setInterval> | null>(null);
  const locationModeRef = useRef<LocationMode>("real");
  const demoCoordsRef = useRef<Coordinates>(DEMO_COORDS);
  const socketRef = useRef<Socket | null>(null);
  const activePeerRef = useRef<NearbyUser | null>(null);
  activePeerRef.current = activePeer;
  const screenRef = useRef<Screen>(screen);
  screenRef.current = screen;

  const activeHandle = useMemo(() => {
    if (isAnonymous) return anonAlias;
    return username.trim() || anonAlias;
  }, [anonAlias, isAnonymous, username]);

  const activeHandleRef = useRef(activeHandle);
  activeHandleRef.current = activeHandle;

  const blockedUsernames = useMemo(
    () => new Set(blockedUsers.map((entry) => entry.username.toLowerCase())),
    [blockedUsers]
  );
  const blockedUsernamesRef = useRef<Set<string>>(blockedUsernames);
  blockedUsernamesRef.current = blockedUsernames;
  const restoredBlocksHandleRef = useRef<string>("");

  // Hydrate offline IndexedDB + localStorage state on mount so saved profile, messages, and chats persist cleanly
  useEffect(() => {
    let active = true;
    void hydrateLocalEngine().then((snapshot) => {
      if (!active) return;
      const saved = snapshot.ownProfile;
      if (saved?.username) {
        setUsername((prev) => prev || saved.username);
        setBio((prev) => prev || saved.bio || "");
        if (Array.isArray(saved.activityTags) && saved.activityTags.length > 0) {
          setActivityTags(saved.activityTags);
        }
        if (saved.gender) {
          setGender(saved.gender);
        }
        if (typeof saved.radius === "number" && saved.radius >= 10 && saved.radius <= 500) {
          setRadius(saved.radius);
        }
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Load any locally persisted blocks when switching handles
  useEffect(() => {
    const cached = loadSavedBlockedForHandle(activeHandle);
    setBlockedUsers(cached);
    restoredBlocksHandleRef.current = "";
  }, [activeHandle]);

  // Presence strictly while app is open & foregrounded — no background tracking
  useEffect(() => {
    const goOffline = () => {
      if (screenRef.current === "main" && activeHandleRef.current) {
        void markPresenceOffline(activeHandleRef.current, true);
      }
    };

    const handleVisibilityChange = () => {
      const visible = document.visibilityState === "visible";
      setIsTabVisible(visible);
      if (!visible) {
        goOffline();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", goOffline);
    window.addEventListener("beforeunload", goOffline);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", goOffline);
      window.removeEventListener("beforeunload", goOffline);
    };
  }, []);

  const showBrowserNotification = useCallback((notif: AppNotification) => {
    if (notifiedIdsRef.current.has(notif.id)) return;
    notifiedIdsRef.current.add(notif.id);
    if (typeof window === "undefined" || !("Notification" in window)) return;
    if (Notification.permission !== "granted") return;

    const title =
      notif.type === "opener"
        ? `New anonymous wave from ${notif.from}`
        : `${notif.from} replied — chat unlocked`;
    try {
      new Notification(title, {
        body: notif.preview,
        icon: "/pwa-192x192.png",
        tag: notif.id,
      });
    } catch {
      // Ignore browser notification errors in restricted iframes
    }
  }, []);

  const requestBrowserNotificationPermission = useCallback(async () => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setBrowserNotifPermission("unsupported");
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setBrowserNotifPermission(result);
    } catch {
      // Ignore permission request errors
    }
  }, []);

  const refreshThreadsAndNotifications = useCallback(
    async (handle: string) => {
      if (!handle || !getSessionToken(handle)) return;
      try {
        const [threads, notifRes, serverBlocks] = await Promise.all([
          fetchDmThreads(handle),
          fetchNotifications(handle),
          fetchBlockedUsers(handle),
        ]);
        setBlockedUsers(serverBlocks);
        saveBlockedForHandle(handle, serverBlocks);
        const blockSet = new Set(serverBlocks.map((b) => b.username.toLowerCase()));
        setDmThreads(threads.filter((t) => !blockSet.has(t.peer.toLowerCase())));
        const filteredNotifs = notifRes.notifications.filter(
          (n) => !blockSet.has(n.from.toLowerCase())
        );
        setNotifications(filteredNotifs);
        for (const item of filteredNotifs) {
          if (!item.read) {
            showBrowserNotification(item);
          } else {
            notifiedIdsRef.current.add(item.id);
          }
        }
      } catch (e) {
        console.error("Failed to refresh threads/notifications:", e);
      }
    },
    [showBrowserNotification]
  );

  const canSync = useMemo(() => {
    return screen === "main" && isTabVisible && Boolean(activeHandle);
  }, [screen, isTabVisible, activeHandle]);

  const getCurrentPosition = useCallback(async (): Promise<Coordinates> => {
    if (locationModeRef.current === "demo") {
      return demoCoordsRef.current;
    }

    return new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          resolve({
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
          });
        },
        (geoError) => reject(new Error(geolocationErrorMessage(geoError))),
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 }
      );
    });
  }, []);

  const refreshLoungeAndMedia = useCallback(
    async (position: Coordinates, activeRadius: number, handle: string) => {
      try {
        const [lounge, media] = await Promise.all([
          fetchLoungeMessages({
            latitude: position.latitude,
            longitude: position.longitude,
            radius: activeRadius,
            viewer: handle,
          }),
          fetchCampusMedia({
            latitude: position.latitude,
            longitude: position.longitude,
            viewer: handle,
          }),
        ]);
        const blocked = blockedUsernamesRef.current;
        setLoungeMessages(lounge.filter((m) => !blocked.has(m.senderAlias.toLowerCase())));
        setMediaItems(media.filter((item) => !blocked.has(item.author.toLowerCase())));
      } catch (e) {
        console.error("Failed to refresh lounge/media:", e);
      }
    },
    []
  );

  const syncAndFetch = useCallback(
    async (manual = false) => {
      if (!activeHandle) return;

      try {
        setError("");
        if (manual) {
          setRefreshing(true);
        } else {
          setLoading(true);
        }

        const position = await getCurrentPosition();
        setCoords(position);

        await updateLocation({
          username: activeHandle,
          bio: isAnonymous ? "" : bio.trim(),
          vibe,
          activityTags,
          dailyStreak: dailyStreak.currentStreak,
          gender,
          isAnonymous,
          latitude: position.latitude,
          longitude: position.longitude,
          radius,
          isVisible,
        });

        // Reconcile any locally cached blocks for this handle with the server once per session
        const handleKey = activeHandle.trim().toLowerCase();
        if (restoredBlocksHandleRef.current !== handleKey) {
          restoredBlocksHandleRef.current = handleKey;
          const cachedBlocks = loadSavedBlockedForHandle(activeHandle);
          if (cachedBlocks.length > 0) {
            await Promise.allSettled(
              cachedBlocks.map((entry) => blockPeer(activeHandle, entry.username))
            );
          }
        }

        const users = await fetchNearbyUsers({
          username: activeHandle,
          latitude: position.latitude,
          longitude: position.longitude,
          radius,
        });

        const blocked = blockedUsernamesRef.current;
        setNearbyUsers(users.filter((u) => !blocked.has(u.username.toLowerCase())));

        if (socketRef.current?.connected) {
          socketRef.current.emit("register", {
            username: activeHandle,
            sessionToken: getSessionToken(activeHandle),
            lat: position.latitude,
            lng: position.longitude,
            radius,
            isVisible,
            isAnonymous,
          });
        }

        await Promise.all([
          refreshLoungeAndMedia(position, radius, activeHandle),
          refreshThreadsAndNotifications(activeHandle),
        ]);
      } catch (syncError: unknown) {
        console.error(syncError);
        const status =
          typeof syncError === "object" &&
          syncError !== null &&
          "response" in syncError
            ? (syncError as { response?: { status?: number } }).response?.status
            : undefined;
        if (isAnonymous && (status === 401 || status === 403)) {
          setAnonAlias(generateAnonymousAlias());
          return;
        }
        const axiosMessage =
          typeof syncError === "object" &&
          syncError !== null &&
          "response" in syncError &&
          typeof (syncError as { response?: { data?: { error?: unknown } } }).response?.data
            ?.error === "string"
            ? (syncError as { response?: { data?: { error?: string } } }).response?.data?.error
            : undefined;
        setError(
          axiosMessage ||
            (syncError instanceof Error
              ? syncError.message
              : "Could not sync nearby users. Please check your connection and try again.")
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [
      activityTags,
      activeHandle,
      bio,
      dailyStreak.currentStreak,
      gender,
      getCurrentPosition,
      isAnonymous,
      isVisible,
      radius,
      refreshLoungeAndMedia,
      refreshThreadsAndNotifications,
      vibe,
    ]
  );

  // Real-time Socket.IO connection (or on-device BroadcastChannel in Local-Only mode)
  useEffect(() => {
    if (screen !== "main" || !isTabVisible) return;

    if (isLocalOnlyMode()) {
      const unsubscribe = subscribeLocalBus((event) => {
        if (event.type === "lounge:message") {
          const msg = event.payload as LoungeMessage;
          if (!msg?.id || blockedUsernamesRef.current.has(msg.senderAlias.toLowerCase())) return;
          setLoungeMessages((prev) =>
            prev.some((m) => m.id === msg.id) ? prev : [...prev, msg].slice(-100)
          );
        } else if (event.type === "dm:message") {
          const msg = event.payload as DirectMessage;
          if (!msg?.id) return;
          void refreshThreadsAndNotifications(activeHandleRef.current);
          const peer = activePeerRef.current;
          const meKey = activeHandleRef.current.toLowerCase();
          if (peer) {
            const peerKey = peer.username.toLowerCase();
            const matches =
              (msg.from.toLowerCase() === meKey && msg.to.toLowerCase() === peerKey) ||
              (msg.from.toLowerCase() === peerKey && msg.to.toLowerCase() === meKey);
            if (matches) {
              setDirectMessages((prev) =>
                prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]
              );
            }
          }
        } else if (event.type === "media:created") {
          const item = event.payload as CampusMediaItem;
          if (!item?.id || blockedUsernamesRef.current.has(item.author.toLowerCase())) return;
          setMediaItems((prev) =>
            prev.some((m) => m.id === item.id) ? prev : [item, ...prev]
          );
        } else if (event.type === "media:updated") {
          const patch = event.payload as {
            id: string;
            likes: number;
            comments: CampusMediaItem["comments"];
          };
          setMediaItems((prev) =>
            prev.map((m) =>
              m.id === patch.id ? { ...m, likes: patch.likes, comments: patch.comments } : m
            )
          );
        }
      });
      return unsubscribe;
    }

    const socketOrigin = resolveSocketUrl() || window.location.origin;

    const socket = io(socketOrigin, {
      transports: ["websocket", "polling"],
      reconnection: true,
    });
    socketRef.current = socket;

    socket.on("connect", () => {
      const currentCoords = coords || demoCoordsRef.current;
      socket.emit("register", {
        username: activeHandleRef.current,
        sessionToken: getSessionToken(activeHandleRef.current),
        lat: currentCoords.latitude,
        lng: currentCoords.longitude,
        radius,
        isVisible,
        isAnonymous,
      });
    });

    socket.on("nearby_change", (event: { type?: string; username?: string }) => {
      if (event?.type === "offline" && event.username) {
        const offlineKey = event.username.toLowerCase();
        setNearbyUsers((prev) =>
          prev.filter((u) => u.username.toLowerCase() !== offlineKey)
        );
        setDmThreads((prev) =>
          prev.map((t) =>
            t.peer.toLowerCase() === offlineKey ? { ...t, peerGender: undefined } : t
          )
        );
        setActivePeer((prev) =>
          prev && prev.username.toLowerCase() === offlineKey
            ? { ...prev, gender: undefined }
            : prev
        );
      }
    });

    socket.on("blocks:updated", (payload: { blocked?: BlockedPeer[] }) => {
      if (!Array.isArray(payload?.blocked)) return;
      const nextList = payload.blocked;
      setBlockedUsers(nextList);
      saveBlockedForHandle(activeHandleRef.current, nextList);
      const nextSet = new Set(nextList.map((b) => b.username.toLowerCase()));
      setNearbyUsers((prev) => prev.filter((u) => !nextSet.has(u.username.toLowerCase())));
      setDmThreads((prev) => prev.filter((t) => !nextSet.has(t.peer.toLowerCase())));
      setNotifications((prev) => prev.filter((n) => !nextSet.has(n.from.toLowerCase())));
      setLoungeMessages((prev) =>
        prev.filter((m) => !nextSet.has(m.senderAlias.toLowerCase()))
      );
      setMediaItems((prev) => prev.filter((item) => !nextSet.has(item.author.toLowerCase())));
      if (
        activePeerRef.current &&
        nextSet.has(activePeerRef.current.username.toLowerCase())
      ) {
        setActivePeer(null);
        setDirectMessages([]);
      }
    });

    socket.on("peer:unavailable", (event: { username?: string }) => {
      if (!event?.username) return;
      const key = event.username.toLowerCase();
      setNearbyUsers((prev) => prev.filter((u) => u.username.toLowerCase() !== key));
      setDmThreads((prev) => prev.filter((t) => t.peer.toLowerCase() !== key));
      setNotifications((prev) => prev.filter((n) => n.from.toLowerCase() !== key));
      if (activePeerRef.current?.username.toLowerCase() === key) {
        setActivePeer(null);
        setDirectMessages([]);
      }
    });

    socket.on("notification:new", (notif: AppNotification) => {
      if (blockedUsernamesRef.current.has(notif.from.toLowerCase())) return;
      setNotifications((prev) => {
        if (prev.some((n) => n.id === notif.id)) return prev;
        return [notif, ...prev].slice(0, 50);
      });
      showBrowserNotification(notif);
      void refreshThreadsAndNotifications(activeHandleRef.current);
    });

    socket.on("lounge:message", (msg: LoungeMessage) => {
      if (blockedUsernamesRef.current.has(msg.senderAlias.toLowerCase())) return;
      setLoungeMessages((prev) => {
        if (prev.some((m) => m.id === msg.id)) return prev;
        return [...prev, msg].slice(-100);
      });
    });

    socket.on("dm:message", (msg: DirectMessage) => {
      if (
        blockedUsernamesRef.current.has(msg.from.toLowerCase()) ||
        blockedUsernamesRef.current.has(msg.to.toLowerCase())
      ) {
        return;
      }
      const meKey = activeHandleRef.current.toLowerCase();
      void refreshThreadsAndNotifications(activeHandleRef.current);
      const peer = activePeerRef.current;
      if (!peer) return;
      const peerKey = peer.username.toLowerCase();
      const matchesThread =
        (msg.from.toLowerCase() === meKey && msg.to.toLowerCase() === peerKey) ||
        (msg.from.toLowerCase() === peerKey && msg.to.toLowerCase() === meKey);
      if (!matchesThread) return;

      setDirectMessages((prev) => {
        if (prev.some((m) => m.id === msg.id)) return prev;
        return [...prev, msg];
      });
    });

    socket.on("media:created", (item: CampusMediaItem) => {
      if (blockedUsernamesRef.current.has(item.author.toLowerCase())) return;
      setMediaItems((prev) => {
        if (prev.some((m) => m.id === item.id)) return prev;
        return [item, ...prev];
      });
    });

    socket.on(
      "media:updated",
      (patch: { id: string; likes: number; comments: CampusMediaItem["comments"] }) => {
        setMediaItems((prev) =>
          prev.map((m) =>
            m.id === patch.id ? { ...m, likes: patch.likes, comments: patch.comments } : m
          )
        );
      }
    );

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, isTabVisible]);

  // Fetch direct messages whenever activePeer changes
  useEffect(() => {
    if (!activePeer || !activeHandle) {
      setDirectMessages([]);
      return;
    }
    let cancelled = false;
    fetchDirectMessages(activeHandle, activePeer.username)
      .then((msgs) => {
        if (!cancelled) setDirectMessages(msgs);
      })
      .catch((e) => console.error("DM load error:", e));
    return () => {
      cancelled = true;
    };
  }, [activePeer, activeHandle]);

  const loadSavedProfileIfAny = useCallback(() => {
    const hydrated = getHydratedOwnProfile();
    if (hydrated?.username) {
      setUsername(hydrated.username);
      setBio(hydrated.bio || "");
      return hydrated;
    }
    const savedProfile = safeLocalStorageGet(PROFILE_KEY);
    if (!savedProfile) return null;
    try {
      const parsed = JSON.parse(savedProfile) as { username?: string; bio?: string };
      if (parsed.username) {
        setUsername(parsed.username);
        setBio(parsed.bio || "");
        return parsed;
      }
    } catch {
      // Ignore corrupt profile JSON
    }
    return null;
  }, []);

  // Enter anonymously using live GPS (no username/ID required)
  const enterAnonymouslyWithLocation = useCallback(async () => {
    setPermissionMessage("");
    if (!navigator.geolocation) {
      setPermissionMessage(
        "Geolocation is not supported by this browser. Try Demo Campus instead."
      );
      return;
    }
    try {
      locationModeRef.current = "real";
      setIsDemoMode(false);
      const current = await getCurrentPosition();
      setCoords(current);
      setIsAnonymous(true);
      setIsVisible(true);
      setScreen("main");
    } catch (permissionError) {
      console.error(permissionError);
      setPermissionMessage(
        permissionError instanceof Error
          ? permissionError.message
          : "Location permission denied. You can also try Demo Campus."
      );
    }
  }, [getCurrentPosition]);

  // Enter with optional profile setup + live GPS
  const requestPermission = useCallback(async () => {
    setPermissionMessage("");
    if (!navigator.geolocation) {
      setPermissionMessage(
        "Geolocation is not supported by this browser. Try Demo Campus instead."
      );
      return;
    }

    try {
      locationModeRef.current = "real";
      setIsDemoMode(false);
      const current = await getCurrentPosition();
      setCoords(current);

      const saved = loadSavedProfileIfAny();
      if (saved?.username) {
        setIsAnonymous(false);
        setScreen("main");
      } else {
        setIsAnonymous(false);
        setScreen("profile");
      }
    } catch (permissionError) {
      console.error(permissionError);
      setPermissionMessage(
        permissionError instanceof Error
          ? permissionError.message
          : "Location permission denied. Please allow location access."
      );
    }
  }, [getCurrentPosition, loadSavedProfileIfAny]);

  // Instant demo campus entry (anonymous by default, zero friction)
  const continueWithDemoLocation = useCallback(
    async (anonymous = true) => {
      locationModeRef.current = "demo";
      setIsDemoMode(true);
      setCoords(demoCoordsRef.current);

      if (anonymous) {
        setIsAnonymous(true);
        setIsVisible(true);
        setScreen("main");
        return;
      }

      const saved = loadSavedProfileIfAny();
      if (saved?.username) {
        setIsAnonymous(false);
        setScreen("main");
        return;
      }
      setIsAnonymous(false);
      setScreen("profile");
    },
    [loadSavedProfileIfAny]
  );

  const moveDemoCoords = useCallback(
    (next: Coordinates) => {
      if (locationModeRef.current !== "demo") return;
      demoCoordsRef.current = next;
      setCoords(next);
      syncAndFetch(false);
    },
    [syncAndFetch]
  );

  const saveProfile = useCallback(() => {
    const cleanUsername = username.trim();
    if (!cleanUsername) {
      setError("Username is required (or choose Continue Anonymously).");
      return;
    }

    const cleanBio = bio.trim();
    safeLocalStorageSet(
      PROFILE_KEY,
      JSON.stringify({ username: cleanUsername, bio: cleanBio })
    );
    saveOwnLocalProfile({
      username: cleanUsername,
      bio: cleanBio,
      activityTags,
      gender,
      radius,
      isAnonymous: false,
    });

    setUsername(cleanUsername);
    setBio(cleanBio);
    setIsAnonymous(false);
    setError("");
    setScreen("main");
  }, [activityTags, bio, gender, radius, username]);

  const skipToAnonymous = useCallback(() => {
    if (!coords) {
      locationModeRef.current = "demo";
      setIsDemoMode(true);
      setCoords(demoCoordsRef.current);
    }
    setIsAnonymous(true);
    setError("");
    setScreen("main");
  }, [coords]);

  const shuffleAlias = useCallback(() => {
    setAnonAlias(generateAnonymousAlias());
  }, []);

  const toggleAnonymousMode = useCallback(() => {
    setIsAnonymous((prev) => {
      const next = !prev;
      if (!next && !username.trim()) {
        setScreen("profile");
      }
      return next;
    });
  }, [username]);

  const favoriteUsernames = useMemo(
    () => new Set(favorites.map((user) => user.username.toLowerCase())),
    [favorites]
  );

  const toggleFavorite = useCallback((user: NearbyUser | FavoriteUser) => {
    const key = user.username.toLowerCase();
    setFavorites((current) => {
      const exists = current.some((entry) => entry.username.toLowerCase() === key);
      const next = exists
        ? current.filter((entry) => entry.username.toLowerCase() !== key)
        : [
            {
              username: user.username,
              bio: user.bio || "",
              isAnonymous: user.isAnonymous,
              vibe: user.vibe,
              activityTags: user.activityTags,
              dailyStreak: user.dailyStreak,
              fullName: user.fullName,
              instagram: user.instagram,
              facebook: user.facebook,
              course: user.course,
              interests: user.interests,
              savedAt: Date.now(),
            },
            ...current,
          ];
      safeLocalStorageSet(FAVORITES_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  // Refresh stored profile snapshots when bookmarked users are seen nearby
  useEffect(() => {
    if (nearbyUsers.length === 0) return;
    setFavorites((current) => {
      if (current.length === 0) return current;
      const nearbyMap = new Map(nearbyUsers.map((u) => [u.username.toLowerCase(), u]));
      let changed = false;
      const updated = current.map((fav) => {
        const live = nearbyMap.get(fav.username.toLowerCase());
        if (!live) return fav;
        const nextTagsKey = (live.activityTags || []).join("|");
        const prevTagsKey = (fav.activityTags || []).join("|");
        if (
          live.bio !== fav.bio ||
          live.fullName !== fav.fullName ||
          live.course !== fav.course ||
          live.vibe !== fav.vibe ||
          live.dailyStreak !== fav.dailyStreak ||
          nextTagsKey !== prevTagsKey ||
          live.instagram !== fav.instagram ||
          live.facebook !== fav.facebook
        ) {
          changed = true;
          return {
            ...fav,
            bio: live.bio || "",
            vibe: live.vibe,
            activityTags: live.activityTags,
            dailyStreak: live.dailyStreak,
            fullName: live.fullName,
            course: live.course,
            instagram: live.instagram,
            facebook: live.facebook,
            interests: live.interests,
          };
        }
        return fav;
      });
      if (changed) {
        safeLocalStorageSet(FAVORITES_KEY, JSON.stringify(updated));
        return updated;
      }
      return current;
    });
  }, [nearbyUsers]);

  // Anonymous Nearby Lounge & 1-on-1 Whisper handlers
  const handleSendLounge = useCallback(
    async (text: string, photoDataUrl?: string) => {
      const pos = coords || demoCoordsRef.current;
      const created = await postLoungeMessage({
        senderAlias: activeHandle,
        isAnonymous,
        text,
        photoDataUrl,
        latitude: pos.latitude,
        longitude: pos.longitude,
      });
      setLoungeMessages((prev) => {
        if (prev.some((m) => m.id === created.id)) return prev;
        return [...prev, { ...created, distance: 0 }];
      });
    },
    [activeHandle, coords, isAnonymous]
  );

  const handleSendDirect = useCallback(
    async (peerUsername: string, text: string, photoDataUrl?: string) => {
      const created = await postDirectMessage({
        from: activeHandle,
        to: peerUsername,
        isAnonymous,
        text,
        photoDataUrl,
      });
      setDirectMessages((prev) => {
        if (prev.some((m) => m.id === created.id)) return prev;
        return [...prev, created];
      });
      await refreshThreadsAndNotifications(activeHandle);
    },
    [activeHandle, isAnonymous, refreshThreadsAndNotifications]
  );

  const handleMarkNotificationRead = useCallback(
    async (notificationId?: string) => {
      if (!activeHandle) return;
      try {
        await markNotificationsRead(activeHandle, notificationId);
        setNotifications((prev) =>
          prev.map((n) => (!notificationId || n.id === notificationId ? { ...n, read: true } : n))
        );
      } catch (e) {
        console.error("Failed to mark notification read:", e);
      }
    },
    [activeHandle]
  );

  const openChatWithUser = useCallback((user: NearbyUser) => {
    if (blockedUsernamesRef.current.has(user.username.toLowerCase())) return;
    setActivePeer(user);
    setActiveTab("chat");
  }, []);

  const handleBlockUser = useCallback(
    async (targetUsername: string) => {
      const cleanTarget = targetUsername.trim();
      if (!cleanTarget || !activeHandle) return;
      const targetKey = cleanTarget.toLowerCase();
      if (targetKey === activeHandle.trim().toLowerCase()) return;

      const res = await blockPeer(activeHandle, cleanTarget);
      const nextBlocked = res.blockedUsers;
      setBlockedUsers(nextBlocked);
      saveBlockedForHandle(activeHandle, nextBlocked);

      setNearbyUsers((prev) => prev.filter((u) => u.username.toLowerCase() !== targetKey));
      setDmThreads((prev) => prev.filter((t) => t.peer.toLowerCase() !== targetKey));
      setNotifications((prev) => prev.filter((n) => n.from.toLowerCase() !== targetKey));
      setLoungeMessages((prev) =>
        prev.filter((m) => m.senderAlias.toLowerCase() !== targetKey)
      );
      setMediaItems((prev) => prev.filter((item) => item.author.toLowerCase() !== targetKey));

      if (activePeerRef.current?.username.toLowerCase() === targetKey) {
        setActivePeer(null);
        setDirectMessages([]);
      }
    },
    [activeHandle]
  );

  const handleUnblockUser = useCallback(
    async (targetUsername: string) => {
      const cleanTarget = targetUsername.trim();
      if (!cleanTarget || !activeHandle) return;

      const res = await unblockPeer(activeHandle, cleanTarget);
      const nextBlocked = res.blockedUsers;
      setBlockedUsers(nextBlocked);
      saveBlockedForHandle(activeHandle, nextBlocked);

      if (screenRef.current === "main") {
        void syncAndFetch(true);
      }
    },
    [activeHandle, syncAndFetch]
  );

  const openNotification = useCallback(
    (notif: AppNotification) => {
      void handleMarkNotificationRead(notif.id);
      const existing = nearbyUsers.find(
        (u) => u.username.toLowerCase() === notif.from.toLowerCase()
      );
      setActivePeer(
        existing ?? {
          username: notif.from,
          bio: "",
          distance: 0,
          isAnonymous: notif.isAnonymous,
          gender: notif.fromGender,
        }
      );
      setActiveTab("chat");
    },
    [handleMarkNotificationRead, nearbyUsers]
  );

  const unreadNotificationsCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  // Media upload, like, comment handlers
  const handlePublishMedia = useCallback(
    async (payload: {
      kind: MediaKind;
      author: string;
      isAnonymous: boolean;
      caption: string;
      spotLabel: string;
      mediaUrl?: string;
      mediaMime?: string;
      slideUrls?: string[];
      reelFilter?: ReelFilter;
      soundMood?: string;
      latitude: number;
      longitude: number;
    }) => {
      const created = await uploadCampusMedia(payload);
      setMediaItems((prev) => {
        if (prev.some((m) => m.id === created.id)) return prev;
        return [created, ...prev];
      });
      if (created.kind === "reel") {
        setSelectedReelId(created.id);
        setActiveTab("reels");
      } else {
        setActiveTab("photos");
      }
    },
    []
  );

  const handleImportMediaDrop = useCallback(
    async (drop: UnpackedCampusDrop): Promise<CampusMediaItem> => {
      const imported = await localImportCampusMedia(drop, coords || demoCoordsRef.current);
      setMediaItems((prev) => [imported, ...prev.filter((m) => m.id !== imported.id)]);
      if (imported.kind === "reel") {
        setSelectedReelId(imported.id);
        setActiveTab("reels");
      } else {
        setActiveTab("photos");
      }
      return imported;
    },
    [coords]
  );

  const handleToggleMediaLike = useCallback(
    async (mediaId: string) => {
      try {
        const updated = await toggleMediaLike(mediaId, activeHandle);
        setMediaItems((prev) =>
          prev.map((m) =>
            m.id === mediaId
              ? { ...m, likes: updated.likes, likedByMe: updated.likedByMe }
              : m
          )
        );
      } catch (e) {
        console.error("Like error:", e);
      }
    },
    [activeHandle]
  );

  const handleAddMediaComment = useCallback(
    async (mediaId: string, text: string) => {
      const updated = await addMediaComment(mediaId, {
        author: activeHandle,
        isAnonymous,
        text,
      });
      setMediaItems((prev) =>
        prev.map((m) => (m.id === mediaId ? { ...m, comments: updated.comments } : m))
      );
    },
    [activeHandle, isAnonymous]
  );

  const openMediaItem = useCallback((item: CampusMediaItem) => {
    if (item.kind === "reel") {
      setSelectedReelId(item.id);
      setActiveTab("reels");
    } else {
      setActiveTab("photos");
    }
  }, []);

  // Campus AI helper chat
  const sendChat = useCallback(async () => {
    const prompt = chatInput.trim();
    if (!prompt) return;

    setChatMessages((current) => [...current, { role: "user", content: prompt }]);
    setChatInput("");
    setChatLoading(true);

    try {
      const response = await sendChatMessage({
        message: prompt,
        username: activeHandle,
        bio: isAnonymous ? "" : bio.trim(),
        nearbyUsers,
      });

      setChatMessages((current) => [
        ...current,
        { role: "assistant", content: response.reply },
      ]);
    } catch (chatError) {
      console.error(chatError);
      setChatMessages((current) => [
        ...current,
        {
          role: "assistant",
          content: "The assistant is temporarily unavailable. Please try again in a moment.",
        },
      ]);
    } finally {
      setChatLoading(false);
    }
  }, [activeHandle, bio, chatInput, isAnonymous, nearbyUsers]);

  // Auto-sync interval
  useEffect(() => {
    if (!canSync) {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      return;
    }

    syncAndFetch(false);

    intervalRef.current = globalThis.setInterval(() => {
      syncAndFetch(false);
    }, UPDATE_INTERVAL_MS);

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [canSync, syncAndFetch]);

  return {
    screen,
    setScreen,
    activeTab,
    setActiveTab,
    username,
    setUsername,
    activeHandle,
    isAnonymous,
    toggleAnonymousMode,
    shuffleAlias,
    bio,
    setBio,
    vibe,
    setVibe,
    activityTags,
    toggleActivityTag,
    dailyStreak,
    gender,
    setGender,
    isVisible,
    setIsVisible,
    radius,
    setRadius,
    coords,
    isDemoMode,
    moveDemoCoords,
    nearbyUsers,
    loading,
    refreshing,
    error,
    permissionMessage,
    viewMode,
    setViewMode,
    listTab,
    setListTab,
    favorites,
    favoriteUsernames,
    toggleFavorite,
    blockedUsers,
    blockedUsernames,
    handleBlockUser,
    handleUnblockUser,
    loungeMessages,
    activePeer,
    setActivePeer,
    directMessages,
    dmThreads,
    notifications,
    unreadNotificationsCount,
    browserNotifPermission,
    requestBrowserNotificationPermission,
    handleMarkNotificationRead,
    openNotification,
    handleSendLounge,
    handleSendDirect,
    openChatWithUser,
    mediaItems,
    selectedReelId,
    handlePublishMedia,
    handleImportMediaDrop,
    handleToggleMediaLike,
    handleAddMediaComment,
    openMediaItem,
    chatOpen,
    setChatOpen,
    chatInput,
    setChatInput,
    chatLoading,
    chatMessages,
    enterAnonymouslyWithLocation,
    openNearbyDevicesStandalone: () => setScreen("devices"),
    requestPermission,
    continueWithDemoLocation,
    saveProfile,
    skipToAnonymous,
    syncAndFetch,
    sendChat,
  };
}
