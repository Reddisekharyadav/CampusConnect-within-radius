import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Ban,
  Bell,
  Camera,
  Compass,
  Film,
  Flame,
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
  Wifi,
  X,
} from "lucide-react";
import { CampusMap } from "./CampusMap";
import { AnonymousChat } from "./AnonymousChat";
import { NearbyDevicesPanel } from "./NearbyDevicesPanel";
import { PWAInstallButton } from "./PWAInstallButton";
import { ThemeToggle } from "./ThemeToggle";
import {
  SwipeableNearbyCard,
  type SwipeWaveMode,
} from "./SwipeableNearbyCard";
import {
  ActivityTagList,
  ActivityTagSelector,
  MAX_ACTIVITY_TAGS,
  resolveUserActivityTags,
} from "./ActivityTagBadges";
import {
  CampusPhotoFeed,
  CampusReelsFeed,
  CreateMediaModal,
} from "./CampusMedia";
import { LocalMediaTransferModal } from "./LocalMediaTransferModal";
import type { UnpackedCampusDrop } from "../services/p2pMediaTransfer";
import type { MainTab } from "../hooks/useCampusRadius";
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
  PublicGender,
  ReelFilter,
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
        className="inline-flex items-center gap-1 rounded-md border border-sky-200 dark:border-sky-800/80 bg-sky-50 dark:bg-sky-950/60 px-1.5 py-0.5 text-[11px] font-semibold text-sky-700 dark:text-sky-300 whitespace-nowrap shrink-0"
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
        className="inline-flex items-center gap-1 rounded-md border border-rose-200 dark:border-rose-800/80 bg-rose-50 dark:bg-rose-950/60 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300 whitespace-nowrap shrink-0"
      >
        <span aria-hidden="true">♀</span>
        Female
      </span>
    );
  }
  return null;
}

function StreakBadge({
  streak,
  compact = false,
}: Readonly<{
  streak?: number;
  compact?: boolean;
}>) {
  if (!streak || streak < 1) return null;
  const label = compact
    ? `${streak}d`
    : streak === 1
    ? "1-day streak"
    : `${streak}-day streak`;

  return (
    <span
      data-daily-streak={streak}
      title={`Active ${streak} consecutive ${streak === 1 ? "day" : "days"}`}
      className={`inline-flex items-center gap-1 rounded-md border border-amber-200 dark:border-amber-800/80 bg-amber-50 dark:bg-amber-950/60 font-semibold text-amber-800 dark:text-amber-300 whitespace-nowrap shrink-0 ${
        compact ? "px-1.5 py-0.5 text-[11px]" : "px-2 py-0.5 text-xs"
      }`}
    >
      <Flame size={compact ? 11 : 12} className="text-orange-500 dark:text-orange-400" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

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
  activityTags,
  onToggleActivityTag,
  dailyStreak,
  onEnterAnonymous,
  onOpenNearbyDevices,
  onContinueWithProfile,
  onDemo,
  permissionMessage,
}: Readonly<{
  gender: GenderOption;
  setGender: (value: GenderOption) => void;
  activityTags: string[];
  onToggleActivityTag: (tag: string) => void;
  dailyStreak: DailyStreakState;
  onEnterAnonymous: () => void;
  onOpenNearbyDevices: () => void;
  onContinueWithProfile: () => void;
  onDemo: () => void;
  permissionMessage: string;
}>) {
  return (
    <main className="min-h-screen bg-[#f6f8fc] dark:bg-slate-950 flex items-center justify-center px-4 py-10 transition-colors">
      <section className="w-full max-w-xl rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-7 sm:p-10 shadow-xs">
        <div className="flex items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2.5 text-blue-600 dark:text-blue-400">
            <Compass size={22} aria-hidden="true" />
            <span className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              CampusRadius
            </span>
          </div>
          <div className="flex items-center gap-2">
            <StreakBadge streak={dailyStreak.currentStreak} />
            <ThemeToggle compact />
          </div>
        </div>

        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-slate-50 text-balance">
          Discover who is nearby—without sharing your identity
        </h1>

        <p className="mt-3 text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
          Explore a live interactive campus map, chat anonymously with people inside your
          radius, drop local photos, and create short Campus Reels. Only your live
          coordinates are used; no location history is ever stored.
        </p>

        {/* Self-declared optional gender picker for anonymous entry */}
        <fieldset className="mt-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4">
          <legend className="px-1 text-xs font-semibold text-slate-800 dark:text-slate-200">
            Optional: Self-declared gender for quick Waves
          </legend>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 mb-3">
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
                        ? "border-sky-500 bg-sky-50 dark:bg-sky-950/70 text-sky-800 dark:text-sky-200"
                        : option.value === "female"
                        ? "border-rose-500 bg-rose-50 dark:bg-rose-950/70 text-rose-800 dark:text-rose-200"
                        : "border-slate-900 dark:border-slate-100 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900"
                      : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600"
                  }`}
                >
                  {option.symbol ? <span aria-hidden="true">{option.symbol}</span> : null}
                  <span>{option.label}</span>
                </button>
              );
            })}
          </div>
        </fieldset>

        {/* Optional mood / current activity tag picker */}
        <fieldset className="mt-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4">
          <legend className="px-1 text-xs font-semibold text-slate-800 dark:text-slate-200">
            Optional: Mood &amp; current activity ({activityTags.length}/{MAX_ACTIVITY_TAGS})
          </legend>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 mb-3">
            Let nearby people know what you&apos;re up to right now. You can change or clear
            these anytime.
          </p>
          <ActivityTagSelector
            selected={activityTags}
            onToggle={onToggleActivityTag}
            compact
          />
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
            onClick={onOpenNearbyDevices}
            className="w-full min-h-[48px] px-5 rounded-xl bg-slate-900 dark:bg-slate-800 text-white text-sm font-semibold hover:bg-slate-800 dark:hover:bg-slate-700 border border-transparent dark:border-slate-700 transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <Wifi size={17} aria-hidden="true" />
            Find Nearby Devices (Wi-Fi / Bluetooth · No Username)
          </button>

          <button
            type="button"
            onClick={onDemo}
            className="w-full min-h-[44px] px-5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-sm font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <MapIcon size={17} aria-hidden="true" />
            Explore Demo Campus Instantly
          </button>

          <button
            type="button"
            onClick={onContinueWithProfile}
            className="w-full min-h-[44px] px-5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-sm font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <User size={16} aria-hidden="true" />
            Sign in with Optional Profile
          </button>

          <PWAInstallButton />
        </div>

        <div className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
          <span>Visible only while app is open</span>
          <span aria-hidden="true">·</span>
          <span>1-message anonymous wave</span>
          <span aria-hidden="true">·</span>
          <span>Free OpenStreetMap radar</span>
        </div>

        {permissionMessage ? (
          <div className="mt-5 rounded-xl border border-amber-200 dark:border-amber-800/80 bg-amber-50 dark:bg-amber-950/60 p-4 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
            <p className="font-semibold text-amber-950 dark:text-amber-100">{permissionMessage}</p>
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
  activityTags,
  onToggleActivityTag,
  dailyStreak,
  onSave,
  onSkipAnonymous,
  error,
}: Readonly<{
  username: string;
  bio: string;
  setUsername: (value: string) => void;
  setBio: (value: string) => void;
  activityTags: string[];
  onToggleActivityTag: (tag: string) => void;
  dailyStreak: DailyStreakState;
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
    <main className="min-h-screen bg-[#f6f8fc] dark:bg-slate-950 flex items-center justify-center px-4 py-10 transition-colors">
      <section className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-7 shadow-xs">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-950 dark:text-slate-50">
              Optional Profile
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Set a campus handle and short intro, or stay completely anonymous.
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <StreakBadge streak={dailyStreak.currentStreak} compact />
            <ThemeToggle compact />
          </div>
        </div>

        <div className="mt-4 rounded-2xl border border-amber-200/80 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/50 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
            <Flame size={15} className="text-orange-500 dark:text-orange-400 shrink-0" aria-hidden="true" />
            <span>
              <strong>
                {dailyStreak.currentStreak}{" "}
                {dailyStreak.currentStreak === 1 ? "day" : "days"}
              </strong>{" "}
              active streak · Open daily to keep it going
            </span>
          </div>
          <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 whitespace-nowrap shrink-0">
            Best: {dailyStreak.longestStreak}d
          </span>
        </div>

        <div className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="username"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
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
              className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="bio"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Short Bio
            </label>
            <textarea
              id="bio"
              rows={3}
              value={bio}
              onChange={(event) => setBio(event.target.value)}
              placeholder="Major, club, or what you're up to around campus"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none resize-none"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Mood &amp; Current Activity
              </span>
              <span className="text-[11px] text-slate-400 dark:text-slate-500">
                {activityTags.length}/{MAX_ACTIVITY_TAGS} selected
              </span>
            </div>
            <ActivityTagSelector
              selected={activityTags}
              onToggle={onToggleActivityTag}
              compact
            />
          </div>

          {error ? (
            <p className="text-xs font-medium text-red-600 dark:text-red-400" role="alert">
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
            className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-sm font-semibold hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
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
  activityTags,
  onToggleActivityTag,
  dailyStreak,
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
  blockedUsers,
  blockedUsernames,
  onBlockUser,
  onUnblockUser,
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
  onImportMediaDrop,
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
  activityTags: string[];
  onToggleActivityTag: (tag: string) => void;
  dailyStreak: DailyStreakState;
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
  blockedUsers: BlockedPeer[];
  blockedUsernames: Set<string>;
  onBlockUser: (username: string) => Promise<void>;
  onUnblockUser: (username: string) => Promise<void>;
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
  onImportMediaDrop: (drop: UnpackedCampusDrop) => Promise<CampusMediaItem>;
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
  const [activityFilter, setActivityFilter] = useState<string | null>(null);
  const [profileModalUsername, setProfileModalUsername] = useState<string | null>(null);
  const [createModalKind, setCreateModalKind] = useState<MediaKind | null>(null);
  const [transferModal, setTransferModal] = useState<
    { mode: "send"; item: CampusMediaItem } | { mode: "receive" } | null
  >(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [blockedModalOpen, setBlockedModalOpen] = useState(false);
  const [pendingBlockTarget, setPendingBlockTarget] = useState<{
    username: string;
    displayName: string;
  } | null>(null);
  const [blockActionLoading, setBlockActionLoading] = useState(false);
  const [unblockingKey, setUnblockingKey] = useState<string | null>(null);
  const [blockActionError, setBlockActionError] = useState("");
  const [waveTargetUsername, setWaveTargetUsername] = useState<string | null>(null);
  const [waveDraft, setWaveDraft] = useState("");
  const [waveSending, setWaveSending] = useState(false);
  const [waveError, setWaveError] = useState("");
  const [dismissedUsernames, setDismissedUsernames] = useState<Set<string>>(() =>
    loadSessionDismissed()
  );
  const [swipeFeedback, setSwipeFeedback] = useState<{
    id: number;
    kind: "wave" | "dismiss" | "info";
    text: string;
    undoKey?: string;
    undoAction?: "dismiss" | "block";
    durationMs: number;
  } | null>(null);
  const [toastPaused, setToastPaused] = useState(false);
  const swipeToastIdRef = useRef(0);
  const swipeToastRemainingRef = useRef(0);
  const swipeWavePendingRef = useRef<Set<string>>(new Set());
  const chatLogRef = useRef<HTMLDivElement>(null);

  const showSwipeFeedback = useCallback(
    (next: {
      kind: "wave" | "dismiss" | "info";
      text: string;
      undoKey?: string;
      undoAction?: "dismiss" | "block";
      durationMs?: number;
    }) => {
      const durationMs = next.durationMs ?? (next.kind === "dismiss" ? 5000 : 3500);
      swipeToastIdRef.current += 1;
      swipeToastRemainingRef.current = durationMs;
      setToastPaused(false);
      setSwipeFeedback({
        id: swipeToastIdRef.current,
        kind: next.kind,
        text: next.text,
        undoKey: next.undoKey,
        undoAction: next.undoAction,
        durationMs,
      });
    },
    []
  );

  useEffect(() => {
    if (!swipeFeedback || toastPaused) return;
    const remaining = Math.max(200, swipeToastRemainingRef.current);
    const startedAt = Date.now();
    const timer = window.setTimeout(() => {
      setSwipeFeedback(null);
      swipeToastRemainingRef.current = 0;
    }, remaining);
    return () => {
      window.clearTimeout(timer);
      const elapsed = Date.now() - startedAt;
      swipeToastRemainingRef.current = Math.max(0, remaining - elapsed);
    };
  }, [swipeFeedback, toastPaused]);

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
        text: `Dismissed ${displayName}`,
        undoKey: key,
        durationMs: 5000,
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
    swipeToastRemainingRef.current = 0;
    setToastPaused(false);
    setSwipeFeedback(null);
  }, []);

  const handleRestoreAllDismissed = useCallback(() => {
    const empty = new Set<string>();
    saveSessionDismissed(empty);
    setDismissedUsernames(empty);
    swipeToastRemainingRef.current = 0;
    setToastPaused(false);
    setSwipeFeedback(null);
  }, []);

  const requestBlockPeer = useCallback((username: string, displayName: string) => {
    setBlockActionError("");
    setPendingBlockTarget({ username, displayName });
  }, []);

  const handleConfirmBlock = useCallback(async () => {
    if (!pendingBlockTarget || blockActionLoading) return;
    const { username: targetUsername, displayName } = pendingBlockTarget;
    setBlockActionLoading(true);
    setBlockActionError("");
    try {
      await onBlockUser(targetUsername);
      setPendingBlockTarget(null);
      setProfileModalUsername((current) =>
        current?.toLowerCase() === targetUsername.toLowerCase() ? null : current
      );
      setWaveTargetUsername((current) =>
        current?.toLowerCase() === targetUsername.toLowerCase() ? null : current
      );
      showSwipeFeedback({
        kind: "dismiss",
        text: `Blocked ${displayName}`,
        undoKey: targetUsername,
        undoAction: "block",
        durationMs: 5000,
      });
    } catch {
      setBlockActionError("Could not block this user right now. Please try again.");
    } finally {
      setBlockActionLoading(false);
    }
  }, [blockActionLoading, onBlockUser, pendingBlockTarget, showSwipeFeedback]);

  const handleUnblockPeer = useCallback(
    async (targetUsername: string) => {
      const key = targetUsername.toLowerCase();
      if (unblockingKey) return;
      setUnblockingKey(key);
      setBlockActionError("");
      try {
        await onUnblockUser(targetUsername);
        swipeToastRemainingRef.current = 0;
        setToastPaused(false);
        setSwipeFeedback(null);
      } catch {
        setBlockActionError("Could not unblock this user right now. Please try again.");
      } finally {
        setUnblockingKey(null);
      }
    },
    [onUnblockUser, unblockingKey]
  );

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

  const unblockedNearbyUsers = useMemo(
    () => nearbyUsers.filter((user) => !blockedUsernames.has(user.username.toLowerCase())),
    [nearbyUsers, blockedUsernames]
  );

  const nearbyByUsername = useMemo(
    () => new Map(unblockedNearbyUsers.map((u) => [u.username.toLowerCase(), u])),
    [unblockedNearbyUsers]
  );

  const visibleNearbyUsers = useMemo(
    () =>
      unblockedNearbyUsers.filter(
        (user) => !dismissedUsernames.has(user.username.toLowerCase())
      ),
    [unblockedNearbyUsers, dismissedUsernames]
  );

  const visibleFavorites = useMemo(
    () => favorites.filter((fav) => !blockedUsernames.has(fav.username.toLowerCase())),
    [favorites, blockedUsernames]
  );

  const dismissedInRangeCount = unblockedNearbyUsers.length - visibleNearbyUsers.length;

  const availableNearbyActivityTags = useMemo(() => {
    const counts = new Map<string, { label: string; count: number }>();
    for (const user of visibleNearbyUsers) {
      for (const tag of resolveUserActivityTags(user)) {
        const key = tag.toLowerCase();
        const existing = counts.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          counts.set(key, { label: tag, count: 1 });
        }
      }
    }
    return Array.from(counts.values()).sort((a, b) => b.count - a.count);
  }, [visibleNearbyUsers]);

  const normalizedQuery = searchQuery.trim().toLowerCase().replace(/^@/, "");
  const filteredNearbyUsers = useMemo(() => {
    return visibleNearbyUsers.filter((user) => {
      const userTags = resolveUserActivityTags(user);
      if (
        activityFilter &&
        !userTags.some((tag) => tag.toLowerCase() === activityFilter.toLowerCase())
      ) {
        return false;
      }
      if (!normalizedQuery) return true;
      const matchesUsername = user.username.toLowerCase().includes(normalizedQuery);
      const matchesFullName = Boolean(
        user.fullName?.toLowerCase().includes(normalizedQuery)
      );
      const matchesTag = Boolean(
        user.interests?.some((tag) => tag.toLowerCase().includes(normalizedQuery))
      );
      const matchesActivity = userTags.some((tag) =>
        tag.toLowerCase().includes(normalizedQuery)
      );
      const matchesGender = Boolean(user.gender?.toLowerCase() === normalizedQuery);
      return matchesUsername || matchesFullName || matchesTag || matchesActivity || matchesGender;
    });
  }, [visibleNearbyUsers, normalizedQuery, activityFilter]);

  const displayedUsers: Array<
    (NearbyUser | FavoriteUser) & { distance?: number; gender?: PublicGender }
  > =
    listTab === "nearby"
      ? filteredNearbyUsers
      : visibleFavorites.map((fav) => {
          const live = nearbyByUsername.get(fav.username.toLowerCase());
          return {
            ...fav,
            distance: live?.distance,
            gender: live?.gender,
            activityTags: live?.activityTags ?? fav.activityTags,
            vibe: live?.vibe ?? fav.vibe,
            dailyStreak: live?.dailyStreak ?? fav.dailyStreak,
          };
        });

  const activeProfileUser = useMemo(() => {
    if (!profileModalUsername) return null;
    const key = profileModalUsername.toLowerCase();
    if (blockedUsernames.has(key)) return null;
    const live = nearbyByUsername.get(key);
    if (live) return live;
    const fav = visibleFavorites.find((f) => f.username.toLowerCase() === key);
    return fav ? { ...fav, distance: undefined, gender: undefined } : null;
  }, [profileModalUsername, blockedUsernames, nearbyByUsername, visibleFavorites]);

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
    { id: "devices", label: "Devices", icon: Wifi },
    { id: "chat", label: "Chat", icon: MessageCircle },
    { id: "photos", label: "Photos", icon: Camera },
    { id: "reels", label: "Reels", icon: Film },
  ];

  const effectiveCoords: Coordinates = coords || {
    latitude: 17.385,
    longitude: 78.4867,
  };

  return (
    <div className="min-h-screen bg-[#f6f8fc] dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-20 md:pb-10 transition-colors">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 h-14 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          {/* Zone 1: Single text brand wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab("radar")}
            className="text-lg font-bold tracking-tight text-slate-950 dark:text-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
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
                      ? "text-blue-600 dark:text-blue-400 border-blue-600 dark:border-blue-400 font-semibold"
                      : "text-slate-600 dark:text-slate-300 border-transparent hover:text-slate-950 dark:hover:text-white"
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
        <section className="relative rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
            <span className="font-semibold text-slate-900 dark:text-slate-100">{activeHandle}</span>
            <StreakBadge streak={dailyStreak.currentStreak} />
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
              ·
            </span>
            <span>{isAnonymous ? "Anonymous (Location Only)" : "Profile Visible"}</span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
              ·
            </span>
            <span className="text-emerald-700 dark:text-emerald-400 font-medium">
              {isVisible ? "Open-only presence" : "Hidden"}
            </span>
            {isDemoMode ? (
              <>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                  ·
                </span>
                <span className="text-blue-700 dark:text-blue-400 font-medium">Demo Campus</span>
              </>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <ThemeToggle />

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
                    : "border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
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
                  className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] z-40 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl overflow-hidden"
                >
                  <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-100 dark:border-slate-800">
                    <div>
                      <h3 className="text-xs font-semibold text-slate-950 dark:text-slate-50">
                        Notifications
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Waves &amp; replies only · No spam pings
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {unreadNotificationsCount > 0 ? (
                        <button
                          type="button"
                          onClick={() => onMarkNotificationRead()}
                          className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          Mark all read
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        aria-label="Close notifications"
                        className="w-7 h-7 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 flex items-center justify-center cursor-pointer"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  </div>

                  {browserNotifPermission === "default" ? (
                    <div className="px-4 py-2.5 bg-blue-50/70 dark:bg-blue-950/50 border-b border-blue-100 dark:border-blue-900/70 flex items-center justify-between gap-2 text-xs">
                      <span className="text-blue-900 dark:text-blue-200">
                        Get browser alerts on waves &amp; replies
                      </span>
                      <button
                        type="button"
                        onClick={onRequestBrowserNotif}
                        className="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-[11px] font-semibold hover:bg-blue-700 shrink-0 cursor-pointer"
                      >
                        Enable
                      </button>
                    </div>
                  ) : null}

                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {notifications.length === 0 ? (
                      <p className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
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
                          className={`w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/80 transition-colors cursor-pointer ${
                            notif.read
                              ? "bg-white dark:bg-slate-900"
                              : "bg-blue-50/40 dark:bg-blue-950/40"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {notif.type === "opener"
                                ? `Wave from ${notif.from}`
                                : `${notif.from} replied`}
                            </span>
                            {!notif.read ? (
                              <span className="w-2 h-2 rounded-full bg-blue-600 dark:bg-blue-400 shrink-0" />
                            ) : null}
                          </div>
                          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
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
                  ? "bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900"
                  : "border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
              }`}
            >
              <Shield size={13} aria-hidden="true" />
              {isAnonymous ? "Anonymous" : "Go Anonymous"}
            </button>

            <button
              type="button"
              onClick={() => {
                setBlockActionError("");
                setBlockedModalOpen(true);
              }}
              aria-label={`Blocked peers${blockedUsers.length > 0 ? `, ${blockedUsers.length} blocked` : ""}`}
              className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Ban size={13} aria-hidden="true" />
              <span>Blocked</span>
              {blockedUsers.length > 0 ? (
                <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {blockedUsers.length}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              onClick={onEditProfile}
              className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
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
                  : "border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
              }`}
            >
              <Sparkles size={13} aria-hidden="true" />
              {chatOpen ? "Close Helper" : "Campus Helper"}
            </button>

            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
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
            className="rounded-xl border border-red-200 dark:border-red-900/80 bg-red-50 dark:bg-red-950/60 px-4 py-3 text-sm text-red-700 dark:text-red-300 flex items-center justify-between gap-3"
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
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Campus Helper
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Ask about nearby people, privacy controls, or campus activity
                </p>
              </div>
              <button
                type="button"
                onClick={() => setChatOpen(false)}
                className="min-h-[36px] min-w-[36px] rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
                aria-label="Close Campus Helper"
              >
                <X size={16} />
              </button>
            </div>

            <div
              ref={chatLogRef}
              className="max-h-52 overflow-y-auto space-y-2 rounded-xl bg-slate-50 dark:bg-slate-950/70 p-3"
              role="log"
              aria-live="polite"
            >
              {chatMessages.map((entry, index) => (
                <div
                  key={`${entry.role}-${index}`}
                  className={`max-w-[85%] rounded-xl px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap ${
                    entry.role === "user"
                      ? "ml-auto bg-blue-600 text-white"
                      : "bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100"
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
                className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none resize-none"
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
                className="inline-flex rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-1"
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
                      : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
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
                      : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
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
                className="min-h-[40px] px-3.5 rounded-xl bg-slate-900 dark:bg-slate-800 border border-transparent dark:border-slate-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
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
                  nearbyUsers={unblockedNearbyUsers}
                  mediaItems={mediaItems}
                  isDemoMode={isDemoMode}
                  onMoveDemoCoords={onMoveDemoCoords}
                  onOpenChatWithUser={onOpenChatWithUser}
                  onBlockUser={(user) =>
                    requestBlockPeer(
                      user.username,
                      user.isAnonymous ? user.username : user.fullName || user.username
                    )
                  }
                  onOpenMediaItem={onOpenMediaItem}
                />

                {/* Radar Controls Card */}
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label
                      htmlFor="visible-toggle"
                      className="flex items-center gap-3 text-sm font-medium text-slate-800 dark:text-slate-200 cursor-pointer"
                    >
                      <input
                        id="visible-toggle"
                        type="checkbox"
                        checked={isVisible}
                        onChange={(e) => setIsVisible(e.target.checked)}
                        className="h-4 w-4 accent-blue-600 rounded"
                      />
                      <span>
                        Visible nearby{" "}
                        <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                          (only while app is open)
                        </span>
                      </span>
                    </label>

                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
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

                  <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Mood &amp; current activity
                      </span>
                      <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                        {activityTags.length}/{MAX_ACTIVITY_TAGS} active
                      </span>
                    </div>
                    <ActivityTagSelector
                      selected={activityTags}
                      onToggle={onToggleActivityTag}
                      compact
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Shown gender{" "}
                      <span className="text-slate-400 dark:text-slate-500">(self-declared)</span>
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
                                  : "bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900"
                                : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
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
                className={`lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4 ${
                  viewMode === "map" ? "hidden lg:block" : "block"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-semibold text-slate-950 dark:text-slate-50">
                    {listTab === "nearby" ? "Nearby People" : "Saved Favorites"}
                  </h2>
                  <div
                    className="inline-flex gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800"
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
                          ? "bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-300 shadow-xs"
                          : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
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
                          ? "bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-300 shadow-xs"
                          : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                      }`}
                    >
                      <Star size={13} className="text-amber-500" aria-hidden="true" />
                      Favorites ({visibleFavorites.length})
                    </button>
                  </div>
                </div>

                {/* Search bar & swipe gesture hint at top of Nearby list */}
                {listTab === "nearby" ? (
                  <div className="space-y-2">
                    <div className="relative flex items-center">
                      <Search
                        size={15}
                        className="absolute left-3.5 text-slate-400 dark:text-slate-500 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Filter by username or tag…"
                        aria-label="Filter nearby users by username or tags"
                        spellCheck={false}
                        className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-10 pr-9 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none"
                      />
                      {searchQuery ? (
                        <button
                          type="button"
                          onClick={() => setSearchQuery("")}
                          aria-label="Clear search"
                          className="absolute right-2.5 w-7 h-7 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center cursor-pointer"
                        >
                          <X size={14} />
                        </button>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      <span>Swipe right to Wave · Swipe left to hide</span>
                      {dismissedInRangeCount > 0 ? (
                        <button
                          type="button"
                          onClick={handleRestoreAllDismissed}
                          className="inline-flex items-center gap-1 font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          <RotateCcw size={11} aria-hidden="true" />
                          {dismissedInRangeCount} hidden · Show all
                        </button>
                      ) : null}
                    </div>

                    {availableNearbyActivityTags.length > 0 ? (
                      <div
                        className="flex items-center gap-1.5 overflow-x-auto pb-0.5"
                        role="group"
                        aria-label="Filter nearby people by current mood or activity"
                      >
                        <button
                          type="button"
                          aria-pressed={activityFilter === null}
                          onClick={() => setActivityFilter(null)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                            activityFilter === null
                              ? "border-slate-900 dark:border-slate-100 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900"
                              : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600"
                          }`}
                        >
                          All ({visibleNearbyUsers.length})
                        </button>
                        {availableNearbyActivityTags.map((item) => {
                          const active =
                            activityFilter?.toLowerCase() === item.label.toLowerCase();
                          return (
                            <button
                              key={item.label}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                setActivityFilter(active ? null : item.label)
                              }
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                                active
                                  ? "border-blue-600 bg-blue-600 text-white"
                                  : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600"
                              }`}
                            >
                              {item.label} ({item.count})
                            </button>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {loading && nearbyUsers.length === 0 ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400 py-6 text-center">
                    Scanning campus radius…
                  </p>
                ) : displayedUsers.length === 0 ? (
                  listTab === "nearby" &&
                  (normalizedQuery || activityFilter) &&
                  visibleNearbyUsers.length > 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 p-4 flex items-center justify-between gap-3">
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        No nearby people match{" "}
                        {activityFilter && normalizedQuery
                          ? `“${activityFilter}” and “${searchQuery.trim()}”`
                          : activityFilter
                          ? `“${activityFilter}”`
                          : `“${searchQuery.trim()}”`}
                        .
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery("");
                          setActivityFilter(null);
                        }}
                        className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0 cursor-pointer"
                      >
                        Clear filter
                      </button>
                    </div>
                  ) : listTab === "nearby" &&
                    dismissedInRangeCount > 0 &&
                    visibleNearbyUsers.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 p-4 flex items-center justify-between gap-3">
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        All {dismissedInRangeCount} nearby{" "}
                        {dismissedInRangeCount === 1 ? "card is" : "cards are"} hidden for this
                        session.
                      </p>
                      <button
                        type="button"
                        onClick={handleRestoreAllDismissed}
                        className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0 cursor-pointer"
                      >
                        Show all
                      </button>
                    </div>
                  ) : (
                    <p className="text-sm text-slate-500 dark:text-slate-400 py-6 text-center">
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

                        const cardClassName = `rounded-xl border ${
                          listTab === "nearby"
                            ? "px-5 py-3.5 transition-shadow"
                            : "p-3.5 transition-colors"
                        } ${
                          isFavorited
                            ? "border-amber-300 dark:border-amber-700/80 bg-amber-50 dark:bg-amber-950/35"
                            : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800/75 hover:border-slate-300 dark:hover:border-slate-700"
                        }`;

                        return (
                          <SwipeableNearbyCard
                            key={user.username}
                            enabled={listTab === "nearby"}
                            dragDisabled={isWaveComposerOpen}
                            isFavorited={isFavorited}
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
                                  <button
                                    type="button"
                                    onClick={() => setProfileModalUsername(user.username)}
                                    className="text-sm font-semibold text-slate-950 dark:text-slate-50 hover:text-blue-600 dark:hover:text-blue-400 truncate text-left cursor-pointer"
                                  >
                                    {displayName}
                                  </button>
                                  <GenderBadge gender={user.gender} />
                                  <StreakBadge streak={user.dailyStreak} compact />
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                  <span>
                                    {user.isAnonymous ? "Anonymous · No ID" : `@${user.username}`}
                                  </span>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <span
                                  className={`text-xs font-mono tabular-nums font-semibold ${
                                    user.distance !== undefined
                                      ? "text-blue-600 dark:text-blue-400"
                                      : "text-slate-400 dark:text-slate-500"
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
                                      ? "border-amber-300 dark:border-amber-700 bg-amber-100 dark:bg-amber-950/70 text-amber-600 dark:text-amber-400"
                                      : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-400 hover:text-amber-500 hover:border-amber-200 dark:hover:border-amber-700"
                                  }`}
                                >
                                  <Star
                                    size={16}
                                    fill={isFavorited ? "currentColor" : "none"}
                                  />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => requestBlockPeer(user.username, displayName)}
                                  aria-label={`Block ${displayName}`}
                                  title={`Block ${displayName}`}
                                  className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-200 dark:hover:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center justify-center transition-colors cursor-pointer"
                                >
                                  <Ban size={15} aria-hidden="true" />
                                </button>
                              </div>
                            </div>

                            <ActivityTagList
                              tags={resolveUserActivityTags(user)}
                              className="mt-2"
                            />

                            {!user.isAnonymous && user.bio ? (
                              <p className="mt-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                {user.bio}
                              </p>
                            ) : null}

                            {!user.isAnonymous && user.course ? (
                              <p className="mt-1.5 text-xs font-medium text-slate-700 dark:text-slate-200">
                                {user.course}
                              </p>
                            ) : null}

                            {user.interests?.length ? (
                              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                                {user.interests.join(" · ")}
                              </p>
                            ) : null}

                            <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-700/80 flex items-center justify-between gap-2">
                              <div className="flex items-center gap-3 text-xs">
                                {!user.isAnonymous && user.instagram ? (
                                  <a
                                    href={`https://instagram.com/${user.instagram.replace(/^@/, "")}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="font-medium text-blue-600 dark:text-blue-400 hover:underline"
                                  >
                                    Instagram
                                  </a>
                                ) : null}
                                {!user.isAnonymous && safeFacebook ? (
                                  <a
                                    href={safeFacebook}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="font-medium text-blue-600 dark:text-blue-400 hover:underline"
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
                                  className="min-h-[34px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-semibold hover:bg-slate-200 dark:hover:bg-slate-700 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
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
                                  className="min-h-[34px] px-3 rounded-lg bg-slate-900 dark:bg-blue-600 text-white text-xs font-semibold hover:bg-blue-600 dark:hover:bg-blue-500 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                                >
                                  <Hand size={13} aria-hidden="true" />
                                  Wave (1 msg)
                                </button>
                              )}
                            </div>

                            {isWaveComposerOpen ? (
                              <div className="mt-2.5 rounded-xl border border-blue-100 dark:border-blue-900/80 bg-blue-50/50 dark:bg-blue-950/40 p-2.5 space-y-2">
                                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                                  <span>
                                    Send <strong>1 anonymous opener</strong> to{" "}
                                    <strong className="text-slate-900 dark:text-slate-100">
                                      {displayName}
                                    </strong>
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
                                    className="flex-1 min-w-0 min-h-[36px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-blue-600 focus:outline-none"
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
                                  <p className="text-[11px] text-red-600 dark:text-red-400" role="alert">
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

        {/* ─── TAB 2: NEARBY DEVICES (WI-FI / BLUETOOTH · NO USERNAME) ─── */}
        {activeTab === "devices" ? (
          <NearbyDevicesPanel active={activeTab === "devices"} coords={coords} />
        ) : null}

        {/* ─── TAB 3: ANONYMOUS NEARBY CHAT ─── */}
        {activeTab === "chat" ? (
          <AnonymousChat
            myHandle={activeHandle}
            isAnonymous={isAnonymous}
            onToggleAnonymous={onToggleAnonymous}
            onShuffleAlias={onShuffleAlias}
            nearbyUsers={unblockedNearbyUsers}
            loungeMessages={loungeMessages}
            activePeer={activePeer}
            onSelectPeer={onSelectPeer}
            directMessages={directMessages}
            dmThreads={dmThreads}
            onSendLounge={onSendLounge}
            onSendDirect={onSendDirect}
            onRequestBlockUser={requestBlockPeer}
            radius={radius}
          />
        ) : null}

        {/* ─── TAB 4: CAMPUS PHOTOS ─── */}
        {activeTab === "photos" ? (
          <CampusPhotoFeed
            photos={photos}
            onOpenCreate={() => setCreateModalKind("photo")}
            onOpenReceive={() => setTransferModal({ mode: "receive" })}
            onShareMedia={(item) => setTransferModal({ mode: "send", item })}
            onToggleLike={onToggleMediaLike}
            onAddComment={onAddMediaComment}
          />
        ) : null}

        {/* ─── TAB 5: CAMPUS REELS ─── */}
        {activeTab === "reels" ? (
          <CampusReelsFeed
            reels={reels}
            initialSelectedId={selectedReelId}
            onOpenCreate={() => setCreateModalKind("reel")}
            onOpenReceive={() => setTransferModal({ mode: "receive" })}
            onShareMedia={(item) => setTransferModal({ mode: "send", item })}
            onToggleLike={onToggleMediaLike}
            onAddComment={onAddMediaComment}
          />
        ) : null}
      </main>

      {/* Mobile Fixed Thumb-Zone Bottom Tab Bar (56px height, well under 15% cap) */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 items-center"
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
                active
                  ? "text-blue-600 dark:text-blue-400"
                  : "text-slate-500 dark:text-slate-400"
              }`}
            >
              <Icon size={20} strokeWidth={active ? 2.25 : 1.8} aria-hidden="true" />
              <span className="text-[11px] font-medium leading-none">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Momentary Floating Swipe Undo / Wave Toast */}
      <div className="pointer-events-none fixed inset-x-0 bottom-[70px] md:bottom-6 z-50 flex justify-center px-4">
        <AnimatePresence mode="wait">
          {swipeFeedback ? (
            <motion.div
              key={swipeFeedback.id}
              role="status"
              aria-live="polite"
              initial={{ opacity: 0, y: 18, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.96, transition: { duration: 0.16 } }}
              transition={{ type: "spring", stiffness: 420, damping: 32 }}
              onMouseEnter={() => setToastPaused(true)}
              onMouseLeave={() => setToastPaused(false)}
              onFocus={() => setToastPaused(true)}
              onBlur={() => setToastPaused(false)}
              data-swipe-toast={swipeFeedback.kind}
              className={`pointer-events-auto relative w-full max-w-sm overflow-hidden rounded-2xl border shadow-xl ${
                swipeFeedback.kind === "wave"
                  ? "border-blue-500/40 bg-slate-900 text-white"
                  : swipeFeedback.kind === "dismiss"
                  ? "border-slate-700 bg-slate-900 text-white"
                  : "border-amber-400/50 bg-slate-900 text-white"
              }`}
            >
              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <span className="text-xs sm:text-sm font-medium text-slate-100 leading-snug">
                  {swipeFeedback.text}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {swipeFeedback.undoKey ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (swipeFeedback.undoAction === "block") {
                          void handleUnblockPeer(swipeFeedback.undoKey!);
                        } else {
                          handleUndoDismiss(swipeFeedback.undoKey!);
                        }
                      }}
                      className="min-h-[34px] px-3 rounded-lg bg-blue-500 hover:bg-blue-400 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <RotateCcw size={13} aria-hidden="true" />
                      Undo
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => {
                      swipeToastRemainingRef.current = 0;
                      setToastPaused(false);
                      setSwipeFeedback(null);
                    }}
                    aria-label="Close notification"
                    className="w-8 h-8 rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>

              {/* Momentary visual countdown indicator */}
              <div className="h-1 w-full bg-slate-800">
                <motion.div
                  key={`${swipeFeedback.id}-${toastPaused ? "paused" : "run"}`}
                  initial={{
                    scaleX: Math.min(
                      1,
                      Math.max(0, swipeToastRemainingRef.current / swipeFeedback.durationMs)
                    ),
                  }}
                  animate={toastPaused ? undefined : { scaleX: 0 }}
                  transition={{
                    duration: Math.max(0.2, swipeToastRemainingRef.current / 1000),
                    ease: "linear",
                  }}
                  className={`h-full origin-left ${
                    swipeFeedback.kind === "wave"
                      ? "bg-blue-400"
                      : swipeFeedback.kind === "dismiss"
                      ? "bg-rose-400"
                      : "bg-amber-400"
                  }`}
                />
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>

      {/* Nearby User Profile View Modal */}
      {activeProfileUser ? (() => {
        const displayName = activeProfileUser.isAnonymous
          ? activeProfileUser.username
          : activeProfileUser.fullName || activeProfileUser.username;
        const isFav = favoriteUsernames.has(activeProfileUser.username.toLowerCase());
        const profileTags = resolveUserActivityTags(activeProfileUser);
        const safeFb =
          activeProfileUser.facebook && /^https?:\/\//i.test(activeProfileUser.facebook)
            ? activeProfileUser.facebook
            : undefined;
        return (
          <div
            className="fixed inset-0 z-50 bg-slate-950/45 dark:bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label={`${displayName} profile`}
            onClick={() => setProfileModalUsername(null)}
          >
            <div
              className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-2xl space-y-4"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold text-slate-950 dark:text-slate-50 truncate">
                      {displayName}
                    </h3>
                    <GenderBadge gender={activeProfileUser.gender} />
                    <StreakBadge streak={activeProfileUser.dailyStreak} />
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {activeProfileUser.isAnonymous
                      ? "Anonymous · Location only"
                      : `@${activeProfileUser.username}`}
                    {activeProfileUser.distance !== undefined
                      ? ` · ${activeProfileUser.distance}m away`
                      : " · Out of range"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setProfileModalUsername(null)}
                  aria-label="Close profile view"
                  className="w-8 h-8 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 flex items-center justify-center cursor-pointer shrink-0"
                >
                  <X size={16} />
                </button>
              </div>

              {profileTags.length > 0 ? (
                <div className="rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 p-3 space-y-1.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Currently up to
                  </p>
                  <ActivityTagList tags={profileTags} />
                </div>
              ) : null}

              {!activeProfileUser.isAnonymous && activeProfileUser.bio ? (
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  {activeProfileUser.bio}
                </p>
              ) : null}

              {!activeProfileUser.isAnonymous && activeProfileUser.course ? (
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {activeProfileUser.course}
                </p>
              ) : null}

              {activeProfileUser.interests?.length ? (
                <div className="space-y-1">
                  <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Interests
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {activeProfileUser.interests.join(" · ")}
                  </p>
                </div>
              ) : null}

              {!activeProfileUser.isAnonymous && (activeProfileUser.instagram || safeFb) ? (
                <div className="flex items-center gap-3 text-xs pt-1">
                  {activeProfileUser.instagram ? (
                    <a
                      href={`https://instagram.com/${activeProfileUser.instagram.replace(/^@/, "")}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      Instagram
                    </a>
                  ) : null}
                  {safeFb ? (
                    <a
                      href={safeFb}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      Facebook
                    </a>
                  ) : null}
                </div>
              ) : null}

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(activeProfileUser)}
                    className={`min-h-[40px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                      isFav
                        ? "border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300"
                        : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
                    }`}
                  >
                    <Star size={14} fill={isFav ? "currentColor" : "none"} />
                    {isFav ? "Saved" : "Save"}
                  </button>
                  <button
                    type="button"
                    onClick={() => requestBlockPeer(activeProfileUser.username, displayName)}
                    className="min-h-[40px] px-3.5 rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/80 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Ban size={14} aria-hidden="true" />
                    Block
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onOpenChatWithUser({
                      ...activeProfileUser,
                      distance: activeProfileUser.distance ?? 0,
                    });
                    setProfileModalUsername(null);
                  }}
                  className="min-h-[40px] px-4 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Hand size={14} aria-hidden="true" />
                  Wave / Chat
                </button>
              </div>
            </div>
          </div>
        );
      })() : null}

      {/* Block Peer Confirmation Modal */}
      {pendingBlockTarget ? (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 dark:bg-black/75 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Confirm blocking ${pendingBlockTarget.displayName}`}
          onClick={() => {
            if (!blockActionLoading) setPendingBlockTarget(null);
          }}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-2xl space-y-4"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-900/70 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <Ban size={18} aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-950 dark:text-slate-50">
                  Block {pendingBlockTarget.displayName}?
                </h3>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  They will no longer appear on your campus map, nearby list, or direct
                  messages, and neither of you will be able to send waves or replies. You can
                  unblock them anytime from the Blocked list.
                </p>
              </div>
            </div>

            {blockActionError ? (
              <p className="text-xs font-medium text-red-600 dark:text-red-400" role="alert">
                {blockActionError}
              </p>
            ) : null}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                disabled={blockActionLoading}
                onClick={() => setPendingBlockTarget(null)}
                className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={blockActionLoading}
                onClick={() => void handleConfirmBlock()}
                className="min-h-[40px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Ban size={13} aria-hidden="true" />
                {blockActionLoading ? "Blocking…" : "Block user"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Blocked Peers Management Modal */}
      {blockedModalOpen ? (
        <div
          className="fixed inset-0 z-50 bg-slate-950/45 dark:bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Blocked peers"
          onClick={() => setBlockedModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-2xl space-y-4"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-950 dark:text-slate-50">
                  Blocked Peers ({blockedUsers.length})
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Blocked users are hidden from your map, nearby directory, and direct messages.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBlockedModalOpen(false)}
                aria-label="Close blocked peers"
                className="w-8 h-8 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 flex items-center justify-center cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            {blockActionError ? (
              <p className="text-xs font-medium text-red-600 dark:text-red-400" role="alert">
                {blockActionError}
              </p>
            ) : null}

            {blockedUsers.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 px-4 py-7 text-center">
                <Ban
                  size={24}
                  className="mx-auto text-slate-300 dark:text-slate-600 mb-2"
                  aria-hidden="true"
                />
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  No blocked peers
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Use the Block button on any nearby card, map pin, profile, or direct message
                  to hide someone immediately.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800">
                {blockedUsers.map((entry) => {
                  const key = entry.username.toLowerCase();
                  const busy = unblockingKey === key;
                  return (
                    <li
                      key={entry.username}
                      className="flex items-center justify-between gap-3 px-3.5 py-3 bg-white dark:bg-slate-900"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {entry.username}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Hidden from map &amp; DMs
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleUnblockPeer(entry.username)}
                        className="min-h-[34px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {busy ? "Unblocking…" : "Unblock"}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setBlockedModalOpen(false)}
                className="min-h-[38px] px-4 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold hover:bg-slate-800 dark:hover:bg-slate-200 cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      ) : null}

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

      {/* Zero-Server P2P & .crdrop Offline Media Transfer Modal */}
      {transferModal ? (
        <LocalMediaTransferModal
          mode={transferModal.mode}
          item={transferModal.mode === "send" ? transferModal.item : null}
          onClose={() => setTransferModal(null)}
          onImportDrop={onImportMediaDrop}
        />
      ) : null}
    </div>
  );
}
