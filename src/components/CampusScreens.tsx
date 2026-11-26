import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence } from "motion/react";
import {
  Bell,
  Camera,
  Compass,
  Film,
  Hand,
  List,
  Lock,
  Map as MapIcon,
  MessageCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Shield,
  Sparkles,
  Star,
  Unlock,
  User,
  X,
} from "lucide-react";
import { CampusMap } from "./CampusMap";
import { AnonymousChat } from "./AnonymousChat";
import { PWAInstallButton } from "./PWAInstallButton";
import {
  SwipeableNearbyCard,
  type SwipeWaveMode,
} from "./SwipeableNearbyCard";
import {
  CampusPhotoFeed,
  CampusReelsFeed,
  CreateMediaModal,
} from "./CampusMedia";
import type { MainTab } from "../hooks/useCampusRadius";
import type {
  AppNotification,
  CampusMediaItem,
  ChatMessage,
  Coordinates,
  DirectMessage,
  DmThreadSummary,
  FavoriteUser,
  GenderOption,
  LoungeMessage,
  MediaKind,
  NearbyUser,
  PublicGender,
  ReelFilter,
  VibeOption,
} from "../types";

const SESSION_DISMISSED_KEY = "campusradius_dismissed_session_v1";
const QUICK_SWIPE_WAVE_TEXT = "👋 Hey! Sending a quick wave from nearby.";

function loadSessionDismissed(): Set<string> {
  try {
    const raw = window.sessionStorage.getItem(SESSION_DISMISSED_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(
        parsed
          .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
          .map((item) => item.toLowerCase())
      );
    }
  } catch {
    // Ignore storage unavailability
  }
  return new Set();
}

function saveSessionDismissed(keys: Set<string>): void {
  try {
    window.sessionStorage.setItem(SESSION_DISMISSED_KEY, JSON.stringify(Array.from(keys)));
  } catch {
    // Ignore storage unavailability
  }
}

const GENDER_OPTIONS: Array<{ value: GenderOption; label: string; symbol?: string }> = [
  { value: "male", label: "Male", symbol: "♂" },
  { value: "female", label: "Female", symbol: "♀" },
  { value: "prefer_not_to_say", label: "Prefer not to say" },
];

function GenderBadge({ gender }: Readonly<{ gender?: PublicGender }>) {
  if (gender === "male") {
    return (
      <span
        data-gender="male"
        className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[11px] font-semibold text-sky-700 whitespace-nowrap shrink-0"
      >
        <span aria-hidden="true">♂</span>
        Male
      </span>
    );
  }
  if (gender === "female") {
    return (
      <span
        data-gender="female"
        className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700 whitespace-nowrap shrink-0"
      >
        <span aria-hidden="true">♀</span>
        Female
      </span>
    );
  }
  return null;
}

const VIBE_OPTIONS: VibeOption[] = [
  "Open to chat",
  "Coffee break",
  "Studying",
  "Exploring",
  "Jamming",
];

function getBrowserName(): string {
  const ua = navigator.userAgent;
  if (/firefox/i.test(ua)) return "Firefox";
  if (/edg\//i.test(ua)) return "Edge";
  if (/opr\//i.test(ua)) return "Opera";
  if (/safari/i.test(ua) && !/chrome/i.test(ua)) return "Safari";
  if (/chrome/i.test(ua)) return "Chrome";
  return "your browser";
}

function getBrowserLocationHint(): string {
  const browser = getBrowserName();
  const hints: Record<string, string> = {
    Chrome: 'Click the site settings icon in the address bar → "Location" → Allow',
    Firefox: "Click the shield icon in the address bar → Permissions → Allow Location",
    Safari: "Go to Safari → Settings → Websites → Location → Allow",
    Edge: "Click the lock icon in the address bar → Permissions → Location → Allow",
    Opera: "Click the site icon in the address bar → Location → Allow",
  };
  return hints[browser] ?? `Allow location access in ${browser} settings.`;
}

// ─── 1. Entry / Location Permission Screen ─────────────────────────────────
export function PermissionScreen({
  gender,
  setGender,
  onEnterAnonymous,
  onContinueWithProfile,
  onDemo,
  permissionMessage,
}: Readonly<{
  gender: GenderOption;
  setGender: (value: GenderOption) => void;
  onEnterAnonymous: () => void;
  onContinueWithProfile: () => void;
  onDemo: () => void;
  permissionMessage: string;
}>) {
  return (
    <main className="min-h-screen bg-[#f6f8fc] flex items-center justify-center px-4 py-10">
      <section className="w-full max-w-xl rounded-3xl bg-white border border-slate-200 p-7 sm:p-10 shadow-xs">
        <div className="flex items-center gap-2.5 text-blue-600 mb-4">
          <Compass size={22} aria-hidden="true" />
          <span className="text-sm font-semibold tracking-tight text-slate-900">
            CampusRadius
          </span>
        </div>

        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 text-balance">
          Discover who is nearby—without sharing your identity
        </h1>

        <p className="mt-3 text-sm sm:text-base text-slate-600 leading-relaxed">
          Explore a live interactive campus map, chat anonymously with people inside your
          radius, drop local photos, and create short Campus Reels. Only your live
          coordinates are used; no location history is ever stored.
        </p>

        {/* Self-declared optional gender picker for anonymous entry */}
        <fieldset className="mt-6 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
          <legend className="px-1 text-xs font-semibold text-slate-800">
            Optional: Self-declared gender for quick Waves
          </legend>
          <p className="text-[11px] text-slate-500 mt-0.5 mb-3">
            Shown on your nearby card only while the app is open. Pick &ldquo;Prefer not to
            say&rdquo; to show nothing.
          </p>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Self-declared gender">
            {GENDER_OPTIONS.map((option) => {
              const selected = gender === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setGender(option.value)}
                  className={`min-h-[40px] px-2.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                    selected
                      ? option.value === "male"
                        ? "border-sky-500 bg-sky-50 text-sky-800"
                        : option.value === "female"
                        ? "border-rose-500 bg-rose-50 text-rose-800"
                        : "border-slate-900 bg-slate-900 text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                  }`}
                >
                  {option.symbol ? <span aria-hidden="true">{option.symbol}</span> : null}
                  <span>{option.label}</span>
                </button>
              );
            })}
          </div>
        </fieldset>

        <div className="mt-6 space-y-3">
          <button
            type="button"
            onClick={onEnterAnonymous}
            className="w-full min-h-[48px] px-5 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <Shield size={17} aria-hidden="true" />
            Enter Anonymously with My Location (No ID)
          </button>

          <button
            type="button"
            onClick={onDemo}
            className="w-full min-h-[48px] px-5 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <MapIcon size={17} aria-hidden="true" />
            Explore Demo Campus Instantly
          </button>

          <button
            type="button"
            onClick={onContinueWithProfile}
            className="w-full min-h-[44px] px-5 rounded-xl border border-slate-200 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50 transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <User size={16} aria-hidden="true" />
            Sign in with Optional Profile
          </button>

          <PWAInstallButton />
        </div>

        <div className="mt-6 pt-5 border-t border-slate-100 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
          <span>Visible only while app is open</span>
          <span aria-hidden="true">·</span>
          <span>1-message anonymous wave</span>
          <span aria-hidden="true">·</span>
          <span>Free OpenStreetMap radar</span>
        </div>

        {permissionMessage ? (
          <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 leading-relaxed">
            <p className="font-semibold text-amber-950">{permissionMessage}</p>
            <p className="mt-1">
              <strong>How to enable in {getBrowserName()}:</strong>{" "}
              {getBrowserLocationHint()}
            </p>
          </div>
        ) : null}
      </section>
    </main>
  );
}

// ─── 2. Optional Profile Setup Screen ──────────────────────────────────────
export function ProfileScreen({
  username,
  bio,
  setUsername,
  setBio,
  onSave,
  onSkipAnonymous,
  error,
}: Readonly<{
  username: string;
  bio: string;
  setUsername: (value: string) => void;
  setBio: (value: string) => void;
  onSave: () => void;
  onSkipAnonymous: () => void;
  error: string;
}>) {
  useEffect(() => {
    document.title = "Profile Setup — CampusRadius";
    return () => {
      document.title = "CampusRadius — Nearby Campus Discovery";
    };
  }, []);

  return (
    <main className="min-h-screen bg-[#f6f8fc] flex items-center justify-center px-4 py-10">
      <section className="w-full max-w-md rounded-3xl bg-white border border-slate-200 p-7 shadow-xs">
        <h1 className="text-xl font-bold text-slate-950">Optional Profile</h1>
        <p className="mt-1 text-sm text-slate-500">
          Set a campus handle and short intro, or stay completely anonymous.
        </p>

        <div className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="username"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              Username
            </label>
            <input
              id="username"
              type="text"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              placeholder="e.g., alex_cs"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="bio"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              Short Bio
            </label>
            <textarea
              id="bio"
              rows={3}
              value={bio}
              onChange={(event) => setBio(event.target.value)}
              placeholder="Major, club, or what you're up to around campus"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none resize-none"
            />
          </div>

          {error ? (
            <p className="text-xs font-medium text-red-600" role="alert">
              {error}
            </p>
          ) : null}

          <button
            type="button"
            onClick={onSave}
            className="w-full min-h-[46px] rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 transition-colors cursor-pointer"
          >
            Save &amp; Continue
          </button>

          <button
            type="button"
            onClick={onSkipAnonymous}
            className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50 transition-colors cursor-pointer"
          >
            Continue Anonymously Instead
          </button>
        </div>
      </section>
    </main>
  );
}

// ─── 3. Main CampusRadius Workspace ────────────────────────────────────────
export function MainScreen({
  activeTab,
  setActiveTab,
  activeHandle,
  isAnonymous,
  onToggleAnonymous,
  onShuffleAlias,
  onEditProfile,
  vibe,
  setVibe,
  gender,
  setGender,
  isVisible,
  setIsVisible,
  radius,
  setRadius,
  coords,
  isDemoMode,
  onMoveDemoCoords,
  nearbyUsers,
  loading,
  refreshing,
  error,
  viewMode,
  setViewMode,
  listTab,
  setListTab,
  favorites,
  favoriteUsernames,
  onToggleFavorite,
  loungeMessages,
  activePeer,
  onSelectPeer,
  directMessages,
  dmThreads,
  notifications,
  unreadNotificationsCount,
  browserNotifPermission,
  onRequestBrowserNotif,
  onMarkNotificationRead,
  onOpenNotification,
  onSendLounge,
  onSendDirect,
  onOpenChatWithUser,
  mediaItems,
  selectedReelId,
  onPublishMedia,
  onToggleMediaLike,
  onAddMediaComment,
  onOpenMediaItem,
  chatOpen,
  setChatOpen,
  chatMessages,
  chatInput,
  setChatInput,
  chatLoading,
  onRefresh,
  onSendChat,
}: Readonly<{
  activeTab: MainTab;
  setActiveTab: (tab: MainTab) => void;
  activeHandle: string;
  isAnonymous: boolean;
  onToggleAnonymous: () => void;
  onShuffleAlias: () => void;
  onEditProfile: () => void;
  vibe: VibeOption;
  setVibe: (value: VibeOption) => void;
  gender: GenderOption;
  setGender: (value: GenderOption) => void;
  isVisible: boolean;
  setIsVisible: (value: boolean) => void;
  radius: number;
  setRadius: (value: number) => void;
  coords: Coordinates | null;
  isDemoMode: boolean;
  onMoveDemoCoords: (next: Coordinates) => void;
  nearbyUsers: NearbyUser[];
  loading: boolean;
  refreshing: boolean;
  error: string;
  viewMode: "list" | "map";
  setViewMode: (value: "list" | "map") => void;
  listTab: "nearby" | "favorites";
  setListTab: (value: "nearby" | "favorites") => void;
  favorites: FavoriteUser[];
  favoriteUsernames: Set<string>;
  onToggleFavorite: (user: NearbyUser | FavoriteUser) => void;
  loungeMessages: LoungeMessage[];
  activePeer: NearbyUser | null;
  onSelectPeer: (user: NearbyUser | null) => void;
  directMessages: DirectMessage[];
  dmThreads: DmThreadSummary[];
  notifications: AppNotification[];
  unreadNotificationsCount: number;
  browserNotifPermission: NotificationPermission | "unsupported";
  onRequestBrowserNotif: () => void;
  onMarkNotificationRead: (notificationId?: string) => void;
  onOpenNotification: (notif: AppNotification) => void;
  onSendLounge: (text: string, photoDataUrl?: string) => Promise<void>;
  onSendDirect: (peerUsername: string, text: string, photoDataUrl?: string) => Promise<void>;
  onOpenChatWithUser: (user: NearbyUser) => void;
  mediaItems: CampusMediaItem[];
  selectedReelId: string | null;
  onPublishMedia: (payload: {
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
  }) => Promise<void>;
  onToggleMediaLike: (id: string) => void;
  onAddMediaComment: (id: string, text: string) => Promise<void>;
  onOpenMediaItem: (item: CampusMediaItem) => void;
  chatOpen: boolean;
  setChatOpen: (value: boolean | ((current: boolean) => boolean)) => void;
  chatMessages: ChatMessage[];
  chatInput: string;
  setChatInput: (value: string) => void;
  chatLoading: boolean;
  onRefresh: () => void;
  onSendChat: () => void;
}>) {
  const [searchQuery, setSearchQuery] = useState("");
  const [createModalKind, setCreateModalKind] = useState<MediaKind | null>(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [waveTargetUsername, setWaveTargetUsername] = useState<string | null>(null);
  const [waveDraft, setWaveDraft] = useState("");
  const [waveSending, setWaveSending] = useState(false);
  const [waveError, setWaveError] = useState("");
  const [dismissedUsernames, setDismissedUsernames] = useState<Set<string>>(() =>
    loadSessionDismissed()
  );
  const [swipeFeedback, setSwipeFeedback] = useState<{
    kind: "wave" | "dismiss" | "info";
    text: string;
    undoKey?: string;
  } | null>(null);
  const swipeFeedbackTimerRef = useRef<number | null>(null);
  const swipeWavePendingRef = useRef<Set<string>>(new Set());
  const chatLogRef = useRef<HTMLDivElement>(null);

  const showSwipeFeedback = useCallback(
    (next: { kind: "wave" | "dismiss" | "info"; text: string; undoKey?: string }) => {
      if (swipeFeedbackTimerRef.current !== null) {
        window.clearTimeout(swipeFeedbackTimerRef.current);
      }
      setSwipeFeedback(next);
      swipeFeedbackTimerRef.current = window.setTimeout(() => {
        setSwipeFeedback(null);
        swipeFeedbackTimerRef.current = null;
      }, 4500);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (swipeFeedbackTimerRef.current !== null) {
        window.clearTimeout(swipeFeedbackTimerRef.current);
      }
    };
  }, []);

  const dmThreadByPeerKey = useMemo(
    () => new Map(dmThreads.map((t) => [t.peer.toLowerCase(), t])),
    [dmThreads]
  );

  const handleDismissNearbyCard = useCallback(
    (user: NearbyUser | FavoriteUser, displayName: string) => {
      const key = user.username.toLowerCase();
      setDismissedUsernames((prev) => {
        if (prev.has(key)) return prev;
        const next = new Set(prev);
        next.add(key);
        saveSessionDismissed(next);
        return next;
      });
      setWaveTargetUsername((current) =>
        current?.toLowerCase() === key ? null : current
      );
      showSwipeFeedback({
        kind: "dismiss",
        text: `Hidden ${displayName} for this session.`,
        undoKey: key,
      });
    },
    [showSwipeFeedback]
  );

  const handleUndoDismiss = useCallback((usernameKey: string) => {
    setDismissedUsernames((prev) => {
      if (!prev.has(usernameKey)) return prev;
      const next = new Set(prev);
      next.delete(usernameKey);
      saveSessionDismissed(next);
      return next;
    });
    setSwipeFeedback(null);
  }, []);

  const handleRestoreAllDismissed = useCallback(() => {
    const empty = new Set<string>();
    saveSessionDismissed(empty);
    setDismissedUsernames(empty);
    setSwipeFeedback(null);
  }, []);

  const handleSwipeRightWave = useCallback(
    async (
      user: (NearbyUser | FavoriteUser) & { distance?: number; gender?: PublicGender },
      displayName: string,
      waveMode: SwipeWaveMode
    ) => {
      if (waveMode === "chat" || waveMode === "reply") {
        onOpenChatWithUser({
          ...user,
          distance: user.distance ?? 0,
        });
        return;
      }

      if (waveMode === "waiting") {
        showSwipeFeedback({
          kind: "info",
          text: `Wave already sent to ${displayName} — waiting for their reply.`,
        });
        return;
      }

      const key = user.username.toLowerCase();
      if (swipeWavePendingRef.current.has(key)) return;
      swipeWavePendingRef.current.add(key);
      try {
        await onSendDirect(user.username, QUICK_SWIPE_WAVE_TEXT);
        setWaveTargetUsername((current) =>
          current?.toLowerCase() === key ? null : current
        );
        showSwipeFeedback({
          kind: "wave",
          text: `Wave sent to ${displayName}! Chat unlocks if they reply.`,
        });
      } catch (err: unknown) {
        const serverMsg =
          typeof err === "object" &&
          err !== null &&
          "response" in err &&
          typeof (err as { response?: { data?: { error?: unknown } } }).response?.data?.error ===
            "string"
            ? (err as { response?: { data?: { error?: string } } }).response?.data?.error
            : undefined;
        showSwipeFeedback({
          kind: "info",
          text: serverMsg || `Could not send wave to ${displayName}.`,
        });
      } finally {
        swipeWavePendingRef.current.delete(key);
      }
    },
    [onOpenChatWithUser, onSendDirect, showSwipeFeedback]
  );

  const handleSendQuickWave = async (peerUsername: string) => {
    const clean = waveDraft.trim();
    if (!clean || waveSending) return;
    setWaveSending(true);
    setWaveError("");
    try {
      await onSendDirect(peerUsername, clean);
      setWaveDraft("");
      setWaveTargetUsername(null);
    } catch (err: unknown) {
      const serverMsg =
        typeof err === "object" &&
        err !== null &&
        "response" in err &&
        typeof (err as { response?: { data?: { error?: unknown } } }).response?.data?.error ===
          "string"
          ? (err as { response?: { data?: { error?: string } } }).response?.data?.error
          : undefined;
      setWaveError(serverMsg || "Could not send wave. Please try again.");
    } finally {
      setWaveSending(false);
    }
  };

  useEffect(() => {
    if (chatLogRef.current) {
      chatLogRef.current.scrollTop = chatLogRef.current.scrollHeight;
    }
  }, [chatMessages]);

  useEffect(() => {
    document.title = `CampusRadius — ${activeHandle}`;
  }, [activeHandle]);

  const photos = useMemo(
    () => mediaItems.filter((item) => item.kind === "photo"),
    [mediaItems]
  );
  const reels = useMemo(
    () => mediaItems.filter((item) => item.kind === "reel"),
    [mediaItems]
  );

  const nearbyByUsername = useMemo(
    () => new Map(nearbyUsers.map((u) => [u.username.toLowerCase(), u])),
    [nearbyUsers]
  );

  const visibleNearbyUsers = useMemo(
    () => nearbyUsers.filter((user) => !dismissedUsernames.has(user.username.toLowerCase())),
    [nearbyUsers, dismissedUsernames]
  );

  const dismissedInRangeCount = nearbyUsers.length - visibleNearbyUsers.length;

  const normalizedQuery = searchQuery.trim().toLowerCase().replace(/^@/, "");
  const filteredNearbyUsers = useMemo(() => {
    if (!normalizedQuery) return visibleNearbyUsers;
    return visibleNearbyUsers.filter((user) => {
      const matchesUsername = user.username.toLowerCase().includes(normalizedQuery);
      const matchesFullName = Boolean(
        user.fullName?.toLowerCase().includes(normalizedQuery)
      );
      const matchesTag = Boolean(
        user.interests?.some((tag) => tag.toLowerCase().includes(normalizedQuery))
      );
      const matchesVibe = Boolean(user.vibe?.toLowerCase().includes(normalizedQuery));
      const matchesGender = Boolean(user.gender?.toLowerCase() === normalizedQuery);
      return matchesUsername || matchesFullName || matchesTag || matchesVibe || matchesGender;
    });
  }, [visibleNearbyUsers, normalizedQuery]);

  const displayedUsers: Array<
    (NearbyUser | FavoriteUser) & { distance?: number; gender?: PublicGender }
  > =
    listTab === "nearby"
      ? filteredNearbyUsers
      : favorites.map((fav) => {
          const live = nearbyByUsername.get(fav.username.toLowerCase());
          return {
            ...fav,
            distance: live?.distance,
            gender: live?.gender,
          };
        });

  const handleAiKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (!chatLoading && chatInput.trim()) {
        onSendChat();
      }
    }
  };

  const navItems: Array<{ id: MainTab; label: string; icon: typeof Compass }> = [
    { id: "radar", label: "Radar", icon: Compass },
    { id: "chat", label: "Chat", icon: MessageCircle },
    { id: "photos", label: "Photos", icon: Camera },
    { id: "reels", label: "Reels", icon: Film },
  ];

  const effectiveCoords: Coordinates = coords || {
    latitude: 17.385,
    longitude: 78.4867,
  };

  return (
    <div className="min-h-screen bg-[#f6f8fc] text-slate-900 pb-20 md:pb-10">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 h-14 bg-white/90 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          {/* Zone 1: Single text brand wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab("radar")}
            className="text-lg font-bold tracking-tight text-slate-950 whitespace-nowrap shrink-0 cursor-pointer"
          >
            CampusRadius
          </button>

          {/* Zone 2: 4 clean single-line navigation links */}
          <nav
            className="hidden md:flex items-center gap-7 text-sm font-medium"
            aria-label="Primary navigation"
          >
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b-2 ${
                    active
                      ? "text-blue-600 border-blue-600 font-semibold"
                      : "text-slate-600 border-transparent hover:text-slate-950"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single primary action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() =>
                setCreateModalKind(activeTab === "reels" ? "reel" : "photo")
              }
              className="min-h-[38px] px-4 rounded-xl bg-blue-600 text-white text-xs sm:text-sm font-semibold hover:bg-blue-700 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus size={15} aria-hidden="true" />
              Post
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Workspace */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 space-y-5">
        {/* Contextual Workspace Toolbar */}
        <section className="relative rounded-2xl bg-white border border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm text-slate-600">
            <span className="font-semibold text-slate-900">{activeHandle}</span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span>{isAnonymous ? "Anonymous (Location Only)" : "Profile Visible"}</span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="text-emerald-700 font-medium">
              {isVisible ? "Open-only presence" : "Hidden"}
            </span>
            {isDemoMode ? (
              <>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span className="text-blue-700 font-medium">Demo Campus</span>
              </>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <PWAInstallButton compact />

            {/* In-App & Browser Notifications Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((prev) => !prev)}
                aria-expanded={notifOpen}
                aria-label={`Notifications${unreadNotificationsCount > 0 ? `, ${unreadNotificationsCount} unread` : ""}`}
                className={`relative min-h-[36px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  notifOpen
                    ? "bg-blue-600 text-white"
                    : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                <Bell size={13} aria-hidden="true" />
                <span>Alerts</span>
                {unreadNotificationsCount > 0 ? (
                  <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                    {unreadNotificationsCount > 9 ? "9+" : unreadNotificationsCount}
                  </span>
                ) : null}
              </button>

              {notifOpen ? (
                <div
                  role="dialog"
                  aria-label="Notifications"
                  className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] z-40 rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden"
                >
                  <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-100">
                    <div>
                      <h3 className="text-xs font-semibold text-slate-950">Notifications</h3>
                      <p className="text-[11px] text-slate-500">
                        Waves &amp; replies only · No spam pings
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {unreadNotificationsCount > 0 ? (
                        <button
                          type="button"
                          onClick={() => onMarkNotificationRead()}
                          className="text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer"
                        >
                          Mark all read
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        aria-label="Close notifications"
                        className="w-7 h-7 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 flex items-center justify-center cursor-pointer"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  </div>

                  {browserNotifPermission === "default" ? (
                    <div className="px-4 py-2.5 bg-blue-50/70 border-b border-blue-100 flex items-center justify-between gap-2 text-xs">
                      <span className="text-blue-900">Get browser alerts on waves &amp; replies</span>
                      <button
                        type="button"
                        onClick={onRequestBrowserNotif}
                        className="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-[11px] font-semibold hover:bg-blue-700 shrink-0 cursor-pointer"
                      >
                        Enable
                      </button>
                    </div>
                  ) : null}

                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                    {notifications.length === 0 ? (
                      <p className="px-4 py-6 text-center text-xs text-slate-500">
                        No alerts yet. When someone sends you an anonymous wave or replies to yours,
                        it appears here.
                      </p>
                    ) : (
                      notifications.map((notif) => (
                        <button
                          key={notif.id}
                          type="button"
                          onClick={() => {
                            setNotifOpen(false);
                            onOpenNotification(notif);
                          }}
                          className={`w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors cursor-pointer ${
                            notif.read ? "bg-white" : "bg-blue-50/40"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900 truncate">
                              {notif.type === "opener"
                                ? `Wave from ${notif.from}`
                                : `${notif.from} replied`}
                            </span>
                            {!notif.read ? (
                              <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0" />
                            ) : null}
                          </div>
                          <p className="mt-0.5 text-xs text-slate-600 line-clamp-2">
                            {notif.preview}
                          </p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              ) : null}
            </div>

            <button
              type="button"
              onClick={onToggleAnonymous}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isAnonymous
                  ? "bg-slate-900 text-white"
                  : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <Shield size={13} aria-hidden="true" />
              {isAnonymous ? "Anonymous" : "Go Anonymous"}
            </button>

            <button
              type="button"
              onClick={onEditProfile}
              className="min-h-[36px] px-3 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <User size={13} aria-hidden="true" />
              Profile
            </button>

            <button
              type="button"
              onClick={() => setChatOpen((prev) => !prev)}
              aria-expanded={chatOpen}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                chatOpen
                  ? "bg-blue-600 text-white"
                  : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <Sparkles size={13} aria-hidden="true" />
              {chatOpen ? "Close Helper" : "Campus Helper"}
            </button>

            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="min-h-[36px] px-3 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw
                size={13}
                className={refreshing ? "animate-spin" : ""}
                aria-hidden="true"
              />
              {refreshing ? "Syncing" : "Refresh"}
            </button>
          </div>
        </section>

        {error ? (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 flex items-center justify-between gap-3"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={onRefresh}
              className="text-xs font-semibold underline shrink-0 cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : null}

        {/* Optional Collapsible Campus Helper Panel */}
        {chatOpen ? (
          <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Campus Helper</h2>
                <p className="text-xs text-slate-500">
                  Ask about nearby people, privacy controls, or campus activity
                </p>
              </div>
              <button
                type="button"
                onClick={() => setChatOpen(false)}
                className="min-h-[36px] min-w-[36px] rounded-lg text-slate-500 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                aria-label="Close Campus Helper"
              >
                <X size={16} />
              </button>
            </div>

            <div
              ref={chatLogRef}
              className="max-h-52 overflow-y-auto space-y-2 rounded-xl bg-slate-50 p-3"
              role="log"
              aria-live="polite"
            >
              {chatMessages.map((entry, index) => (
                <div
                  key={`${entry.role}-${index}`}
                  className={`max-w-[85%] rounded-xl px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap ${
                    entry.role === "user"
                      ? "ml-auto bg-blue-600 text-white"
                      : "bg-white border border-slate-200 text-slate-800"
                  }`}
                >
                  {entry.content}
                </div>
              ))}
            </div>

            <div className="flex items-end gap-2">
              <textarea
                rows={2}
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={handleAiKeyDown}
                placeholder="Ask who is nearby or how anonymous chat works…"
                disabled={chatLoading}
                className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none resize-none"
              />
              <button
                type="button"
                onClick={onSendChat}
                disabled={chatLoading || !chatInput.trim()}
                className="min-h-[44px] px-4 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Send size={15} aria-hidden="true" />
                {chatLoading ? "…" : "Ask"}
              </button>
            </div>
          </section>
        ) : null}

        {/* ─── TAB 1: RADAR (FREE LEAFLET MAP + NEARBY / FAVORITES) ─── */}
        {activeTab === "radar" ? (
          <div className="space-y-4">
            {/* Mobile Map / List quick switch */}
            <div className="flex lg:hidden items-center justify-between gap-2">
              <div
                className="inline-flex rounded-xl bg-white border border-slate-200 p-1"
                role="tablist"
                aria-label="Radar view mode"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === "map"}
                  onClick={() => setViewMode("map")}
                  className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                    viewMode === "map"
                      ? "bg-blue-600 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <MapIcon size={14} aria-hidden="true" />
                  Map
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === "list"}
                  onClick={() => setViewMode("list")}
                  className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                    viewMode === "list"
                      ? "bg-blue-600 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <List size={14} aria-hidden="true" />
                  List ({visibleNearbyUsers.length})
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  onSelectPeer(null);
                  setActiveTab("chat");
                }}
                className="min-h-[40px] px-3.5 rounded-xl bg-slate-900 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <MessageCircle size={14} aria-hidden="true" />
                Nearby Lounge
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Left 7 cols: Live Leaflet Campus Map + Radius Controls */}
              <div
                className={`lg:col-span-7 space-y-4 ${
                  viewMode === "list" ? "hidden lg:block" : "block"
                }`}
              >
                <CampusMap
                  coords={effectiveCoords}
                  radius={radius}
                  nearbyUsers={nearbyUsers}
                  mediaItems={mediaItems}
                  isDemoMode={isDemoMode}
                  onMoveDemoCoords={onMoveDemoCoords}
                  onOpenChatWithUser={onOpenChatWithUser}
                  onOpenMediaItem={onOpenMediaItem}
                />

                {/* Radar Controls Card */}
                <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label
                      htmlFor="visible-toggle"
                      className="flex items-center gap-3 text-sm font-medium text-slate-800 cursor-pointer"
                    >
                      <input
                        id="visible-toggle"
                        type="checkbox"
                        checked={isVisible}
                        onChange={(e) => setIsVisible(e.target.checked)}
                        className="h-4 w-4 accent-blue-600 rounded"
                      />
                      <span>
                        Visible nearby <span className="text-xs font-normal text-slate-500">(only while app is open)</span>
                      </span>
                    </label>

                    <span className="text-sm font-semibold text-slate-900 font-mono tabular-nums">
                      Radius: {radius}m
                    </span>
                  </div>

                  <input
                    id="radius"
                    type="range"
                    min={10}
                    max={500}
                    step={10}
                    value={radius}
                    onChange={(event) => setRadius(Number(event.target.value))}
                    aria-label="Discovery radius in meters"
                    className="w-full"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    <span className="text-xs font-medium text-slate-500">Current vibe</span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {VIBE_OPTIONS.map((option) => (
                        <button
                          key={option}
                          type="button"
                          onClick={() => setVibe(vibe === option ? "" : option)}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                            vibe === option
                              ? "bg-blue-600 text-white"
                              : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                          }`}
                        >
                          {option}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    <span className="text-xs font-medium text-slate-500">
                      Shown gender <span className="text-slate-400">(self-declared)</span>
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Self-declared gender">
                      {GENDER_OPTIONS.map((option) => {
                        const selected = gender === option.value;
                        return (
                          <button
                            key={option.value}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            onClick={() => setGender(option.value)}
                            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer inline-flex items-center gap-1 ${
                              selected
                                ? option.value === "male"
                                  ? "bg-sky-600 text-white"
                                  : option.value === "female"
                                  ? "bg-rose-600 text-white"
                                  : "bg-slate-900 text-white"
                                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                            }`}
                          >
                            {option.symbol ? <span aria-hidden="true">{option.symbol}</span> : null}
                            {option.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              {/* Right 5 cols: Nearby / Favorites Directory with Search & Star Bookmarks */}
              <section
                className={`lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4 ${
                  viewMode === "map" ? "hidden lg:block" : "block"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-semibold text-slate-950">
                    {listTab === "nearby" ? "Nearby People" : "Saved Favorites"}
                  </h2>
                  <div
                    className="inline-flex gap-1 p-1 rounded-xl bg-slate-100"
                    role="tablist"
                    aria-label="User list filter"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={listTab === "nearby"}
                      onClick={() => setListTab("nearby")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        listTab === "nearby"
                          ? "bg-white text-blue-600 shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      Nearby ({visibleNearbyUsers.length})
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={listTab === "favorites"}
                      onClick={() => setListTab("favorites")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        listTab === "favorites"
                          ? "bg-white text-blue-600 shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      <Star size={13} className="text-amber-500" aria-hidden="true" />
                      Favorites ({favorites.length})
                    </button>
                  </div>
                </div>

                {/* Search bar & swipe gesture hint at top of Nearby list */}
                {listTab === "nearby" ? (
                  <div className="space-y-2">
                    <div className="relative flex items-center">
                      <Search
                        size={15}
                        className="absolute left-3.5 text-slate-400 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Filter by username or tag…"
                        aria-label="Filter nearby users by username or tags"
                        spellCheck={false}
                        className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-9 text-sm text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
                      />
                      {searchQuery ? (
                        <button
                          type="button"
                          onClick={() => setSearchQuery("")}
                          aria-label="Clear search"
                          className="absolute right-2.5 w-7 h-7 rounded-lg text-slate-500 hover:bg-slate-200 flex items-center justify-center cursor-pointer"
                        >
                          <X size={14} />
                        </button>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-[11px] text-slate-500">
                      <span>Swipe right to Wave · Swipe left to hide</span>
                      {dismissedInRangeCount > 0 ? (
                        <button
                          type="button"
                          onClick={handleRestoreAllDismissed}
                          className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline cursor-pointer"
                        >
                          <RotateCcw size={11} aria-hidden="true" />
                          {dismissedInRangeCount} hidden · Show all
                        </button>
                      ) : null}
                    </div>

                    {swipeFeedback ? (
                      <div
                        role="status"
                        aria-live="polite"
                        className={`rounded-xl border px-3 py-2 text-xs flex items-center justify-between gap-2 ${
                          swipeFeedback.kind === "wave"
                            ? "border-blue-200 bg-blue-50 text-blue-900"
                            : swipeFeedback.kind === "dismiss"
                            ? "border-slate-200 bg-slate-100 text-slate-800"
                            : "border-amber-200 bg-amber-50 text-amber-900"
                        }`}
                      >
                        <span className="font-medium">{swipeFeedback.text}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          {swipeFeedback.undoKey ? (
                            <button
                              type="button"
                              onClick={() => handleUndoDismiss(swipeFeedback.undoKey!)}
                              className="font-semibold text-blue-700 hover:underline cursor-pointer"
                            >
                              Undo
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => setSwipeFeedback(null)}
                            aria-label="Dismiss status message"
                            className="text-slate-400 hover:text-slate-700 cursor-pointer"
                          >
                            <X size={13} />
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {loading && nearbyUsers.length === 0 ? (
                  <p className="text-sm text-slate-500 py-6 text-center">
                    Scanning campus radius…
                  </p>
                ) : displayedUsers.length === 0 ? (
                  listTab === "nearby" && normalizedQuery && visibleNearbyUsers.length > 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 flex items-center justify-between gap-3">
                      <p className="text-xs text-slate-600">
                        No nearby people match &ldquo;{searchQuery.trim()}&rdquo;.
                      </p>
                      <button
                        type="button"
                        onClick={() => setSearchQuery("")}
                        className="text-xs font-semibold text-blue-600 hover:underline shrink-0 cursor-pointer"
                      >
                        Clear filter
                      </button>
                    </div>
                  ) : listTab === "nearby" &&
                    dismissedInRangeCount > 0 &&
                    visibleNearbyUsers.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 flex items-center justify-between gap-3">
                      <p className="text-xs text-slate-600">
                        All {dismissedInRangeCount} nearby{" "}
                        {dismissedInRangeCount === 1 ? "card is" : "cards are"} hidden for this
                        session.
                      </p>
                      <button
                        type="button"
                        onClick={handleRestoreAllDismissed}
                        className="text-xs font-semibold text-blue-600 hover:underline shrink-0 cursor-pointer"
                      >
                        Show all
                      </button>
                    </div>
                  ) : (
                    <p className="text-sm text-slate-500 py-6 text-center">
                      {listTab === "nearby"
                        ? "No visible users in range. Expand your radius slider to scan wider."
                        : "No bookmarked profiles yet. Tap the star icon on any card to save them."}
                    </p>
                  )
                ) : (
                  <ul
                    className="space-y-3 max-h-[540px] overflow-y-auto pr-0.5"
                    aria-label={listTab === "nearby" ? "Nearby users" : "Saved favorite users"}
                  >
                    <AnimatePresence initial={false}>
                      {displayedUsers.map((user) => {
                        const isFavorited = favoriteUsernames.has(user.username.toLowerCase());
                        const displayName = user.isAnonymous
                          ? user.username
                          : user.fullName || user.username;
                        const safeFacebook =
                          user.facebook && /^https?:\/\//i.test(user.facebook)
                            ? user.facebook
                            : undefined;
                        const thread = dmThreadByPeerKey.get(user.username.toLowerCase());
                        const isWaveComposerOpen =
                          waveTargetUsername?.toLowerCase() === user.username.toLowerCase();
                        const isPendingMyWave =
                          thread?.status === "pending_reply" && !thread.isIncomingOpener;
                        const isIncomingWave = Boolean(thread?.isIncomingOpener);
                        const isUnlocked = thread?.status === "unlocked";
                        const waveMode: SwipeWaveMode = isUnlocked
                          ? "chat"
                          : isIncomingWave
                          ? "reply"
                          : isPendingMyWave
                          ? "waiting"
                          : "wave";

                        const cardClassName = `rounded-xl border p-3.5 transition-colors ${
                          isFavorited
                            ? "border-amber-300 bg-amber-50"
                            : "border-slate-200 bg-white hover:border-slate-300"
                        }`;

                        return (
                          <SwipeableNearbyCard
                            key={user.username}
                            enabled={listTab === "nearby"}
                            dragDisabled={isWaveComposerOpen}
                            waveMode={waveMode}
                            cardClassName={cardClassName}
                            onSwipeRight={() =>
                              void handleSwipeRightWave(user, displayName, waveMode)
                            }
                            onSwipeLeft={() => handleDismissNearbyCard(user, displayName)}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 min-w-0">
                                  <p className="text-sm font-semibold text-slate-950 truncate">
                                    {displayName}
                                  </p>
                                  <GenderBadge gender={user.gender} />
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 mt-0.5">
                                  <span>
                                    {user.isAnonymous ? "Anonymous · No ID" : `@${user.username}`}
                                  </span>
                                  {user.vibe ? (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="text-slate-700 font-medium">
                                        {user.vibe}
                                      </span>
                                    </>
                                  ) : null}
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <span
                                  className={`text-xs font-mono tabular-nums font-semibold ${
                                    user.distance !== undefined
                                      ? "text-blue-600"
                                      : "text-slate-400"
                                  }`}
                                >
                                  {user.distance !== undefined
                                    ? `${user.distance}m`
                                    : "Out of range"}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => onToggleFavorite(user)}
                                  aria-pressed={isFavorited}
                                  aria-label={
                                    isFavorited
                                      ? `Remove ${displayName} from favorites`
                                      : `Bookmark ${displayName}`
                                  }
                                  className={`w-9 h-9 rounded-lg border flex items-center justify-center transition-colors cursor-pointer ${
                                    isFavorited
                                      ? "border-amber-300 bg-amber-100 text-amber-600"
                                      : "border-slate-200 bg-white text-slate-400 hover:text-amber-500 hover:border-amber-200"
                                  }`}
                                >
                                  <Star
                                    size={16}
                                    fill={isFavorited ? "currentColor" : "none"}
                                  />
                                </button>
                              </div>
                            </div>

                            {!user.isAnonymous && user.bio ? (
                              <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                                {user.bio}
                              </p>
                            ) : null}

                            {!user.isAnonymous && user.course ? (
                              <p className="mt-1.5 text-xs font-medium text-slate-700">
                                {user.course}
                              </p>
                            ) : null}

                            {user.interests?.length ? (
                              <p className="mt-2 text-xs text-slate-500">
                                {user.interests.join(" · ")}
                              </p>
                            ) : null}

                            <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                              <div className="flex items-center gap-3 text-xs">
                                {!user.isAnonymous && user.instagram ? (
                                  <a
                                    href={`https://instagram.com/${user.instagram.replace(/^@/, "")}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="font-medium text-blue-600 hover:underline"
                                  >
                                    Instagram
                                  </a>
                                ) : null}
                                {!user.isAnonymous && safeFacebook ? (
                                  <a
                                    href={safeFacebook}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="font-medium text-blue-600 hover:underline"
                                  >
                                    Facebook
                                  </a>
                                ) : null}
                              </div>

                              {isUnlocked ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenChatWithUser({
                                      ...user,
                                      distance: user.distance ?? 0,
                                    })
                                  }
                                  className="min-h-[34px] px-3 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                                >
                                  <Unlock size={13} aria-hidden="true" />
                                  Chat unlocked
                                </button>
                              ) : isIncomingWave ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenChatWithUser({
                                      ...user,
                                      distance: user.distance ?? 0,
                                    })
                                  }
                                  className="min-h-[34px] px-3 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                                >
                                  <Hand size={13} aria-hidden="true" />
                                  Reply to wave
                                </button>
                              ) : isPendingMyWave ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenChatWithUser({
                                      ...user,
                                      distance: user.distance ?? 0,
                                    })
                                  }
                                  className="min-h-[34px] px-3 rounded-lg border border-slate-200 bg-slate-100 text-slate-600 text-xs font-semibold hover:bg-slate-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                                >
                                  <Lock size={13} aria-hidden="true" />
                                  Wave sent · Waiting
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setWaveError("");
                                    setWaveDraft("");
                                    setWaveTargetUsername(
                                      isWaveComposerOpen ? null : user.username
                                    );
                                  }}
                                  className="min-h-[34px] px-3 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-blue-600 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                                >
                                  <Hand size={13} aria-hidden="true" />
                                  Wave (1 msg)
                                </button>
                              )}
                            </div>

                            {isWaveComposerOpen ? (
                              <div className="mt-2.5 rounded-xl border border-blue-100 bg-blue-50/50 p-2.5 space-y-2">
                                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                                  <span>
                                    Send <strong>1 anonymous opener</strong> to{" "}
                                    <strong className="text-slate-900">{displayName}</strong>
                                  </span>
                                  <GenderBadge gender={user.gender} />
                                  <span>· Chat unlocks only if they reply.</span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="text"
                                    value={waveDraft}
                                    onChange={(e) => setWaveDraft(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter") {
                                        e.preventDefault();
                                        void handleSendQuickWave(user.username);
                                      }
                                    }}
                                    placeholder={`Say hi to ${displayName}…`}
                                    className="flex-1 min-w-0 min-h-[36px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    disabled={waveSending || !waveDraft.trim()}
                                    onClick={() => void handleSendQuickWave(user.username)}
                                    className="min-h-[36px] px-3 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-50 shrink-0 cursor-pointer"
                                  >
                                    {waveSending ? "…" : "Send"}
                                  </button>
                                </div>
                                {waveError ? (
                                  <p className="text-[11px] text-red-600" role="alert">
                                    {waveError}
                                  </p>
                                ) : null}
                              </div>
                            ) : null}
                          </SwipeableNearbyCard>
                        );
                      })}
                    </AnimatePresence>
                  </ul>
                )}
              </section>
            </div>
          </div>
        ) : null}

        {/* ─── TAB 2: ANONYMOUS NEARBY CHAT ─── */}
        {activeTab === "chat" ? (
          <AnonymousChat
            myHandle={activeHandle}
            isAnonymous={isAnonymous}
            onToggleAnonymous={onToggleAnonymous}
            onShuffleAlias={onShuffleAlias}
            nearbyUsers={nearbyUsers}
            loungeMessages={loungeMessages}
            activePeer={activePeer}
            onSelectPeer={onSelectPeer}
            directMessages={directMessages}
            dmThreads={dmThreads}
            onSendLounge={onSendLounge}
            onSendDirect={onSendDirect}
            radius={radius}
          />
        ) : null}

        {/* ─── TAB 3: CAMPUS PHOTOS ─── */}
        {activeTab === "photos" ? (
          <CampusPhotoFeed
            photos={photos}
            onOpenCreate={() => setCreateModalKind("photo")}
            onToggleLike={onToggleMediaLike}
            onAddComment={onAddMediaComment}
          />
        ) : null}

        {/* ─── TAB 4: CAMPUS REELS ─── */}
        {activeTab === "reels" ? (
          <CampusReelsFeed
            reels={reels}
            initialSelectedId={selectedReelId}
            onOpenCreate={() => setCreateModalKind("reel")}
            onToggleLike={onToggleMediaLike}
            onAddComment={onAddMediaComment}
          />
        ) : null}
      </main>

      {/* Mobile Fixed Thumb-Zone Bottom Tab Bar (56px height, well under 15% cap) */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-4 items-center"
        aria-label="Mobile navigation"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`h-full flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                active ? "text-blue-600" : "text-slate-500"
              }`}
            >
              <Icon size={20} strokeWidth={active ? 2.25 : 1.8} aria-hidden="true" />
              <span className="text-[11px] font-medium leading-none">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Photo & Reel Creation Modal */}
      {createModalKind ? (
        <CreateMediaModal
          initialKind={createModalKind}
          coords={effectiveCoords}
          myHandle={activeHandle}
          defaultAnonymous={isAnonymous}
          onClose={() => setCreateModalKind(null)}
          onPublish={onPublishMedia}
        />
      ) : null}
    </div>
  );
}
