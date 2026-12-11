import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import crypto from "crypto";
import mongoose from "mongoose";
import cors from "cors";
import dotenv from "dotenv";
import { Server } from "socket.io";
import http from "http";
import { computeDeviceSignalEstimate } from "./src/utils/deviceSignal";

dotenv.config();

const app = express();
const server = http.createServer(app);
const explicitAllowedOrigins = new Set(
  (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((entry) => entry.trim().replace(/\/+$/, "").toLowerCase())
    .filter(Boolean)
);

const isAllowedOrigin = (origin: string | undefined): boolean => {
  if (!origin) return true;
  const normalized = origin.trim().replace(/\/+$/, "").toLowerCase();
  if (explicitAllowedOrigins.has(normalized)) return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return true;
  if (/^(capacitor|ionic):\/\/localhost$/i.test(origin)) return true;
  if (/^chrome-extension:\/\//i.test(origin)) return true;
  if (/^https:\/\/[a-z0-9-]+\.run\.app$/i.test(origin)) return true;
  return false;
};

const io = new Server(server, {
  cors: {
    origin: (origin, callback) => {
      callback(null, isAllowedOrigin(origin));
    },
  },
});

const PORT = Number(process.env.PORT) || 3000;

app.use((_req, res, next) => {
  res.setHeader("Access-Control-Allow-Private-Network", "true");
  next();
});



app.use(
  cors({
    origin: (origin, callback) => {
      if (isAllowedOrigin(origin)) {
        callback(null, true);
      } else {
        callback(null, false);
      }
    },
    methods: ["GET", "HEAD", "PUT", "PATCH", "POST", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "Access-Control-Request-Private-Network",
    ],
    optionsSuccessStatus: 204,
  })
);
// Allow up to 16mb JSON payloads for base64 campus photo and short reel uploads
app.use(express.json({ limit: "16mb" }));

// MongoDB Setup
const MONGODB_URI = process.env.MONGODB_URI;
const isPlaceholder = MONGODB_URI?.includes("<username>");

if (!MONGODB_URI || isPlaceholder) {
  console.log("CampusRadius running in in-memory preview mode.");
} else {
  mongoose
    .connect(MONGODB_URI, {
      serverSelectionTimeoutMS: 3000,
    })
    .then(() => console.log("Connected to MongoDB storage."))
    .catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`MongoDB unavailable (${msg}); continuing in in-memory preview mode.`);
    });
}

// ─── Data Types ────────────────────────────────────────────────────────────
interface SocialLinks {
  instagram?: string;
  linkedin?: string;
  github?: string;
  facebook?: string;
  twitter?: string;
  phone?: string;
}

type GenderOption = "male" | "female" | "prefer_not_to_say";
type PublicGender = "male" | "female";

interface StoredUser {
  username: string;
  usernameKey: string;
  fullName?: string;
  bio: string;
  vibe?: string;
  activityTags?: string[];
  dailyStreak?: number;
  gender?: GenderOption;
  isAnonymous: boolean;
  instagram?: string;
  facebook?: string;
  course?: string;
  interests?: string[];
  socialLinks?: SocialLinks;
  isVisible: boolean;
  isOnline?: boolean;
  radius: number;
  location: {
    type: "Point";
    coordinates: [number, number];
  };
  lastActive: Date;
  isDemo?: boolean;
}

interface StoredLoungeMessage {
  id: string;
  senderAlias: string;
  isAnonymous: boolean;
  text: string;
  photoDataUrl?: string;
  latitude: number;
  longitude: number;
  timestamp: string;
}

type DirectMessageKind = "opener" | "reply" | "message";
type DmThreadStatus = "none" | "pending_reply" | "unlocked";

interface StoredDirectMessage {
  id: string;
  from: string;
  fromKey: string;
  to: string;
  toKey: string;
  isAnonymous: boolean;
  kind: DirectMessageKind;
  text: string;
  photoDataUrl?: string;
  timestamp: string;
}

interface StoredNotification {
  id: string;
  recipient: string;
  recipientKey: string;
  from: string;
  isAnonymous: boolean;
  type: "opener" | "reply";
  messageId: string;
  preview: string;
  read: boolean;
  timestamp: string;
}

interface StoredBlockEntry {
  username: string;
  usernameKey: string;
  blockedAt: string;
}

interface StoredMediaComment {
  id: string;
  author: string;
  isAnonymous: boolean;
  text: string;
  timestamp: string;
}

interface StoredMediaItem {
  id: string;
  kind: "photo" | "reel";
  author: string;
  isAnonymous: boolean;
  caption: string;
  spotLabel: string;
  mediaUrl?: string;
  mediaMime?: string;
  slideUrls?: string[];
  visualPreset?: "library" | "quad" | "amphitheatre" | "hackathon" | "walkway";
  reelFilter?: "natural" | "golden" | "film" | "noir";
  soundMood?: string;
  latitude: number;
  longitude: number;
  likedBy: Set<string>;
  comments: StoredMediaComment[];
  createdAt: string;
}

interface IUser extends mongoose.Document, Omit<StoredUser, "isDemo"> {}

const userSchema = new mongoose.Schema<IUser>({
  username: { type: String, required: true, trim: true },
  usernameKey: { type: String, required: true, unique: true, trim: true },
  fullName: { type: String, default: "", trim: true },
  bio: { type: String, default: "" },
  vibe: { type: String, default: "" },
  activityTags: { type: [String], default: [] },
  dailyStreak: { type: Number, default: 0 },
  gender: {
    type: String,
    enum: ["male", "female", "prefer_not_to_say"],
    default: "prefer_not_to_say",
  },
  isAnonymous: { type: Boolean, default: false },
  instagram: { type: String, default: "", trim: true },
  facebook: { type: String, default: "", trim: true },
  course: { type: String, default: "", trim: true },
  interests: { type: [String], default: [] },
  socialLinks: {
    instagram: String,
    linkedin: String,
    github: String,
    facebook: String,
    twitter: String,
    phone: String,
  },
  isVisible: { type: Boolean, default: true },
  isOnline: { type: Boolean, default: true },
  radius: { type: Number, default: 100 },
  location: {
    type: { type: String, enum: ["Point"], default: "Point" },
    coordinates: { type: [Number], required: true },
  },
  lastActive: { type: Date, default: Date.now },
});

userSchema.index({ location: "2dsphere" });

const UserModel =
  (mongoose.models.User as mongoose.Model<IUser> | undefined) ||
  mongoose.model<IUser>("User", userSchema);

interface IBlock extends mongoose.Document {
  blockerKey: string;
  targetUsername: string;
  targetKey: string;
  blockedAt: Date;
}

const blockSchema = new mongoose.Schema<IBlock>({
  blockerKey: { type: String, required: true, trim: true },
  targetUsername: { type: String, required: true, trim: true },
  targetKey: { type: String, required: true, trim: true },
  blockedAt: { type: Date, default: Date.now },
});

blockSchema.index({ blockerKey: 1, targetKey: 1 }, { unique: true });

const BlockModel =
  (mongoose.models.Block as mongoose.Model<IBlock> | undefined) ||
  mongoose.model<IBlock>("Block", blockSchema);

// ─── Seeded Campus Preview State (Near DEMO_COORDS 17.385, 78.4867) ────────
const inMemoryUsers: StoredUser[] = [
  {
    username: "aisha_cse",
    usernameKey: "aisha_cse",
    fullName: "Aisha Khan",
    bio: "CSE student usually around the central library and hackathon tables.",
    vibe: "Studying",
    activityTags: ["Studying", "Coffee break"],
    dailyStreak: 7,
    gender: "female",
    isAnonymous: false,
    instagram: "@aisha.codes",
    facebook: "https://facebook.com/aisha.campusdemo",
    course: "B.Tech CSE, 3rd year",
    interests: ["AI", "Hackathons", "Coffee"],
    isVisible: true,
    radius: 500,
    location: { type: "Point", coordinates: [78.48695, 17.38525] },
    lastActive: new Date(),
    isDemo: true,
  },
  {
    username: "rahul_design",
    usernameKey: "rahul_design",
    fullName: "Rahul Mehta",
    bio: "UI/UX club volunteer. Happy to review app screens and campus posters.",
    vibe: "Looking for lunch",
    activityTags: ["Looking for lunch", "Free to talk"],
    dailyStreak: 4,
    gender: "male",
    isAnonymous: false,
    instagram: "@rahul.pixel",
    facebook: "https://facebook.com/rahul.campusdemo",
    course: "B.Des Communication Design",
    interests: ["Design", "Figma", "Photography"],
    isVisible: true,
    radius: 500,
    location: { type: "Point", coordinates: [78.48642, 17.38482] },
    lastActive: new Date(),
    isDemo: true,
  },
  {
    username: "Nearby Ghost #204",
    usernameKey: "nearby ghost #204",
    fullName: "",
    bio: "",
    vibe: "Free to talk",
    activityTags: ["Free to talk", "Chilling"],
    dailyStreak: 2,
    gender: "prefer_not_to_say",
    isAnonymous: true,
    interests: ["Anonymous", "Campus Walk"],
    isVisible: true,
    radius: 500,
    location: { type: "Point", coordinates: [78.48682, 17.38472] },
    lastActive: new Date(),
    isDemo: true,
  },
  {
    username: "sneha_mba",
    usernameKey: "sneha_mba",
    fullName: "Sneha Reddy",
    bio: "MBA student looking for study partners and startup event buddies.",
    vibe: "Studying",
    activityTags: ["Studying", "Exploring"],
    dailyStreak: 12,
    gender: "female",
    isAnonymous: false,
    instagram: "@sneha.startups",
    facebook: "https://facebook.com/sneha.campusdemo",
    course: "MBA, 1st year",
    interests: ["Startups", "Marketing", "Events"],
    isVisible: true,
    radius: 500,
    location: { type: "Point", coordinates: [78.48713, 17.38558] },
    lastActive: new Date(),
    isDemo: true,
  },
  {
    username: "arjun_music",
    usernameKey: "arjun_music",
    fullName: "Arjun Nair",
    bio: "Guitarist near the amphitheatre. Drop by for acoustic jam sessions.",
    vibe: "Jamming",
    activityTags: ["Jamming", "Free to talk"],
    dailyStreak: 5,
    gender: "male",
    isAnonymous: false,
    instagram: "@arjun.jams",
    facebook: "https://facebook.com/arjun.campusdemo",
    course: "B.A. Media Studies",
    interests: ["Music", "Open mic", "Film"],
    isVisible: true,
    radius: 500,
    location: { type: "Point", coordinates: [78.48703, 17.38455] },
    lastActive: new Date(),
    isDemo: true,
  },
];

const loungeMessages: StoredLoungeMessage[] = [
  {
    id: "seed-lounge-1",
    senderAlias: "Nearby Ghost #204",
    isAnonymous: true,
    text: "Anyone around the library courtyard? The iced coffee cart just opened!",
    latitude: 17.38472,
    longitude: 78.48682,
    timestamp: new Date(Date.now() - 1000 * 60 * 14).toISOString(),
  },
  {
    id: "seed-lounge-2",
    senderAlias: "aisha_cse",
    isAnonymous: false,
    text: "Heading over in 5 mins — saving two seats near the north window.",
    latitude: 17.38525,
    longitude: 78.48695,
    timestamp: new Date(Date.now() - 1000 * 60 * 8).toISOString(),
  },
  {
    id: "seed-lounge-3",
    senderAlias: "arjun_music",
    isAnonymous: false,
    text: "Acoustic sunset jam at the amphitheatre steps at 5:30 PM, everyone welcome!",
    latitude: 17.38455,
    longitude: 78.48703,
    timestamp: new Date(Date.now() - 1000 * 60 * 3).toISOString(),
  },
];

const directMessages: StoredDirectMessage[] = [];
const notificationsByUserKey = new Map<string, StoredNotification[]>();
const blockedUsersByBlockerKey = new Map<string, Map<string, StoredBlockEntry>>();
const PRESENCE_TTL_MS = Math.max(2000, Number(process.env.PRESENCE_TTL_MS) || 45_000);

const hasBlocked = (blockerKey: string, targetKey: string): boolean => {
  if (!blockerKey || !targetKey) return false;
  return blockedUsersByBlockerKey.get(blockerKey)?.has(targetKey) ?? false;
};

const isBlockedBetween = (userAKey: string, userBKey: string): boolean => {
  if (!userAKey || !userBKey) return false;
  return hasBlocked(userAKey, userBKey) || hasBlocked(userBKey, userAKey);
};

const getBlockedListForUser = (blockerKey: string): Array<{ username: string; blockedAt: string }> => {
  const map = blockedUsersByBlockerKey.get(blockerKey);
  if (!map) return [];
  return Array.from(map.values())
    .map((entry) => ({ username: entry.username, blockedAt: entry.blockedAt }))
    .sort((a, b) => new Date(b.blockedAt).getTime() - new Date(a.blockedAt).getTime());
};

const getDisplayNameForKey = (userKey: string): string => {
  const found = inMemoryUsers.find((u) => u.usernameKey === userKey);
  return found?.username || userKey;
};

const sanitizeGender = (value: unknown): GenderOption => {
  if (typeof value !== "string") return "prefer_not_to_say";
  const normalized = value.trim().toLowerCase();
  if (normalized === "male" || normalized === "female") return normalized;
  return "prefer_not_to_say";
};

const MAX_ACTIVITY_TAGS = 3;

const sanitizeActivityTags = (value: unknown, fallbackVibe: string): string[] => {
  const seen = new Set<string>();
  const result: string[] = [];

  if (Array.isArray(value)) {
    for (const item of value) {
      const clean = sanitizeString(item, 32);
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(clean);
      if (result.length >= MAX_ACTIVITY_TAGS) break;
    }
    return result;
  }

  if (fallbackVibe) {
    result.push(fallbackVibe);
  }
  return result;
};

const sanitizeDailyStreak = (value: unknown): number => {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.min(3650, Math.floor(num));
};

const isUserCurrentlyVisibleNearby = (
  user: Pick<StoredUser, "isVisible" | "isOnline" | "lastActive" | "isDemo">,
  nowMs = Date.now()
): boolean => {
  if (!user.isVisible) return false;
  if (user.isDemo) return true;
  const activeMs =
    user.lastActive instanceof Date
      ? user.lastActive.getTime()
      : new Date(user.lastActive).getTime();
  return user.isOnline !== false && activeMs >= nowMs - PRESENCE_TTL_MS;
};

const getPublicGenderIfVisible = (
  user:
    | Pick<StoredUser, "gender" | "isVisible" | "isOnline" | "lastActive" | "isDemo">
    | undefined
): PublicGender | undefined => {
  if (!user || !isUserCurrentlyVisibleNearby(user)) return undefined;
  return user.gender === "male" || user.gender === "female" ? user.gender : undefined;
};

const lookupPublicGenderByKey = (userKey: string): PublicGender | undefined => {
  const user = inMemoryUsers.find((u) => u.usernameKey === userKey);
  return getPublicGenderIfVisible(user);
};

const getDmThreadMeta = (
  userAKey: string,
  userBKey: string
): {
  status: DmThreadStatus;
  openerBy: string | null;
  openerByKey: string | null;
  messageCount: number;
  lastMessage?: StoredDirectMessage;
} => {
  const threadMsgs = directMessages.filter(
    (m) =>
      (m.fromKey === userAKey && m.toKey === userBKey) ||
      (m.fromKey === userBKey && m.toKey === userAKey)
  );
  if (threadMsgs.length === 0) {
    return { status: "none", openerBy: null, openerByKey: null, messageCount: 0 };
  }
  const first = threadMsgs[0];
  const hasReplyFromRecipient = threadMsgs.some((m) => m.fromKey !== first.fromKey);
  return {
    status: hasReplyFromRecipient ? "unlocked" : "pending_reply",
    openerBy: first.from,
    openerByKey: first.fromKey,
    messageCount: threadMsgs.length,
    lastMessage: threadMsgs[threadMsgs.length - 1],
  };
};

const createDmNotification = (msg: StoredDirectMessage) => {
  const notif: StoredNotification = {
    id: crypto.randomUUID(),
    recipient: msg.to,
    recipientKey: msg.toKey,
    from: msg.from,
    isAnonymous: msg.isAnonymous,
    type: msg.kind === "opener" ? "opener" : "reply",
    messageId: msg.id,
    preview: (msg.text || "Sent a photo").slice(0, 120),
    read: false,
    timestamp: msg.timestamp,
  };

  const list = notificationsByUserKey.get(msg.toKey) ?? [];
  list.unshift(notif);
  if (list.length > 50) {
    list.length = 50;
  }
  notificationsByUserKey.set(msg.toKey, list);

  const { recipientKey: _rk, ...publicNotif } = notif;
  io.to(`user:${msg.toKey}`).emit("notification:new", publicNotif);
  return publicNotif;
};

const markUserOffline = async (usernameKey: string): Promise<boolean> => {
  let updatedUsername: string | null = null;
  const idx = inMemoryUsers.findIndex((u) => u.usernameKey === usernameKey && !u.isDemo);
  if (idx >= 0) {
    inMemoryUsers[idx].isOnline = false;
    updatedUsername = inMemoryUsers[idx].username;
  }

  const isMongoConnected = mongoose.connection.readyState === 1;
  if (MONGODB_URI && !isPlaceholder && isMongoConnected) {
    const doc = await UserModel.findOneAndUpdate(
      { usernameKey },
      { $set: { isOnline: false } },
      { new: true }
    );
    if (doc) {
      updatedUsername = doc.username;
    }
  }

  if (updatedUsername) {
    io.emit("nearby_change", {
      type: "offline",
      username: updatedUsername,
    });
    return true;
  }
  return false;
};

const campusMedia: StoredMediaItem[] = [
  {
    id: "seed-photo-1",
    kind: "photo",
    author: "rahul_design",
    isAnonymous: false,
    caption: "Afternoon light across the quiet 3rd-floor study desk. Best spot on campus for sketching wireframes.",
    spotLabel: "Central Library · North Wing",
    visualPreset: "library",
    latitude: 17.38518,
    longitude: 78.48688,
    likedBy: new Set(["aisha_cse", "sneha_mba"]),
    comments: [
      {
        id: "seed-c-1",
        author: "Nearby Ghost #204",
        isAnonymous: true,
        text: "That corner desk has the fastest Wi-Fi too!",
        timestamp: new Date(Date.now() - 1000 * 60 * 18).toISOString(),
      },
    ],
    createdAt: new Date(Date.now() - 1000 * 60 * 42).toISOString(),
  },
  {
    id: "seed-photo-2",
    kind: "photo",
    author: "Anonymous #718",
    isAnonymous: true,
    caption: "Golden hour breeze across the main quad before evening club meetups.",
    spotLabel: "Main Campus Quad",
    visualPreset: "quad",
    latitude: 17.38492,
    longitude: 78.48655,
    likedBy: new Set(["arjun_music", "rahul_design", "aisha_cse"]),
    comments: [],
    createdAt: new Date(Date.now() - 1000 * 60 * 95).toISOString(),
  },
  {
    id: "seed-reel-1",
    kind: "reel",
    author: "arjun_music",
    isAnonymous: false,
    caption: "Sunset acoustic warm-up at the amphitheatre steps — swing by if you hear the guitar!",
    spotLabel: "Open Amphitheatre",
    visualPreset: "amphitheatre",
    reelFilter: "golden",
    soundMood: "Acoustic Sunset · 15s",
    latitude: 17.38458,
    longitude: 78.48701,
    likedBy: new Set(["rahul_design", "sneha_mba", "aisha_cse", "Nearby Ghost #204"]),
    comments: [
      {
        id: "seed-rc-1",
        author: "sneha_mba",
        isAnonymous: false,
        text: "Sounds amazing from across the lawn!",
        timestamp: new Date(Date.now() - 1000 * 60 * 12).toISOString(),
      },
    ],
    createdAt: new Date(Date.now() - 1000 * 60 * 28).toISOString(),
  },
  {
    id: "seed-reel-2",
    kind: "reel",
    author: "aisha_cse",
    isAnonymous: false,
    caption: "24-hour prototype sprint in Lab 4B. Fresh whiteboard sketches and way too much espresso.",
    spotLabel: "Innovation Lab 4B",
    visualPreset: "hackathon",
    reelFilter: "film",
    soundMood: "Lo-Fi Night Sprint · 20s",
    latitude: 17.38532,
    longitude: 78.48698,
    likedBy: new Set(["rahul_design", "arjun_music"]),
    comments: [],
    createdAt: new Date(Date.now() - 1000 * 60 * 70).toISOString(),
  },
  {
    id: "seed-reel-3",
    kind: "reel",
    author: "Anonymous #509",
    isAnonymous: true,
    caption: "Quick bike glide down the east oak walkway between lectures.",
    spotLabel: "East Oak Walkway",
    visualPreset: "walkway",
    reelFilter: "natural",
    soundMood: "Campus Ambient · 12s",
    latitude: 17.38545,
    longitude: 78.48638,
    likedBy: new Set(["aisha_cse"]),
    comments: [],
    createdAt: new Date(Date.now() - 1000 * 60 * 120).toISOString(),
  },
];

// ─── Validation & Utility Helpers ──────────────────────────────────────────
const isValidCoordinate = (lat: unknown, lng: unknown): lat is number =>
  typeof lat === "number" &&
  typeof lng === "number" &&
  Number.isFinite(lat) &&
  Number.isFinite(lng) &&
  lat >= -90 &&
  lat <= 90 &&
  lng >= -180 &&
  lng <= 180;

const sanitizeString = (value: unknown, maxLen: number): string =>
  typeof value === "string" ? value.trim().slice(0, maxLen) : "";

const clampRadius = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) && value >= 10 && value <= 500
    ? value
    : 100;

// Strictly allow safe raster images and standard video data URLs (blocks SVG/HTML XSS)
const SAFE_IMAGE_DATA_URL = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const SAFE_VIDEO_DATA_URL = /^data:video\/(mp4|webm|quicktime);base64,[A-Za-z0-9+/=]+$/;

const validateMediaDataUrl = (value: unknown, allowVideo: boolean): string | undefined => {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const trimmed = value.trim();
  // Cap individual uploaded data URLs at ~12MB base64
  if (trimmed.length > 12 * 1024 * 1024) return undefined;
  if (SAFE_IMAGE_DATA_URL.test(trimmed)) return trimmed;
  if (allowVideo && SAFE_VIDEO_DATA_URL.test(trimmed)) return trimmed;
  return undefined;
};

const getDistance = (lat1: number, lon1: number, lat2: number, lon2: number): number => {
  const R = 6371e3;
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
  const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
};

const serializeMediaItem = (
  item: StoredMediaItem,
  viewerKey: string,
  refLat?: number,
  refLng?: number
) => ({
  id: item.id,
  kind: item.kind,
  author: item.author,
  isAnonymous: item.isAnonymous,
  caption: item.caption,
  spotLabel: item.spotLabel,
  mediaUrl: item.mediaUrl,
  mediaMime: item.mediaMime,
  slideUrls: item.slideUrls,
  visualPreset: item.visualPreset,
  reelFilter: item.reelFilter,
  soundMood: item.soundMood,
  latitude: item.latitude,
  longitude: item.longitude,
  distance:
    refLat !== undefined && refLng !== undefined
      ? Math.round(getDistance(refLat, refLng, item.latitude, item.longitude))
      : undefined,
  likes: item.likedBy.size,
  likedByMe: viewerKey ? item.likedBy.has(viewerKey) : false,
  comments: item.comments,
  createdAt: item.createdAt,
});

// ─── Real-Time Socket Tracking ─────────────────────────────────────────────
interface ConnectedUserState {
  username: string;
  usernameKey: string;
  lat: number;
  lng: number;
  radius: number;
  isVisible: boolean;
  isAnonymous: boolean;
}

const connectedUsers = new Map<string, ConnectedUserState>();

// ─── Anonymous Nearby Devices (Same Wi-Fi, Bluetooth & Zero-Install Invite) ─
type DeviceFormFactor = "phone" | "tablet" | "laptop" | "desktop";
type DeviceMatchReason =
  | "same_wifi"
  | "bluetooth_beacon"
  | "wifi_and_bluetooth"
  | "nearby_code"
  | "direct_invite";

interface NearbyDeviceState {
  socketId: string;
  deviceId: string;
  deviceCode: string;
  deviceType: DeviceFormFactor;
  platformLabel: string;
  bluetoothReady: boolean;
  bluetoothBeaconHash?: string;
  bluetoothBeaconLabel?: string;
  roomCode?: string;
  roomCodeHash?: string;
  inviteToken: string;
  inviteGreeting: string;
  pairedDeviceIds: Set<string>;
  greetedDeviceIds: Set<string>;
  networkGroupId: string;
  rttMs?: number;
  latitude?: number;
  longitude?: number;
  joinedAt: string;
  lastSeenAt: number;
}

const DEFAULT_INVITE_GREETING = "Hi! Want to chat anonymously nearby?";
const NEARBY_NETWORK_SECRET = crypto.randomBytes(32);
const nearbyDevicesBySocket = new Map<string, NearbyDeviceState>();
const nearbyDeviceRateWindow = new Map<string, number[]>();

const hashNearbyKey = (namespace: string, rawValue: string): string =>
  crypto
    .createHmac("sha256", NEARBY_NETWORK_SECRET)
    .update(`${namespace}:${rawValue}`)
    .digest("hex")
    .slice(0, 20);

const sanitizeDeviceType = (value: unknown): DeviceFormFactor => {
  if (
    value === "phone" ||
    value === "tablet" ||
    value === "laptop" ||
    value === "desktop"
  ) {
    return value;
  }
  return "laptop";
};

const sanitizeRoomCode = (value: unknown): string | undefined => {
  if (typeof value !== "string") return undefined;
  const cleaned = value
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "")
    .slice(0, 16);
  return cleaned.length >= 2 ? cleaned : undefined;
};

const sanitizeInviteToken = (value: unknown): string | undefined => {
  if (typeof value !== "string") return undefined;
  const cleaned = value.trim().replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32);
  return cleaned.length >= 8 ? cleaned : undefined;
};

const extractSocketNetworkGroupId = (
  headers: Record<string, string | string[] | undefined>,
  remoteAddress: string | undefined
): string => {
  const forwarded = headers["x-forwarded-for"];
  const rawForwarded = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  const firstHop =
    typeof rawForwarded === "string" && rawForwarded.trim()
      ? rawForwarded.split(",")[0].trim()
      : "";
  let ip = firstHop || (remoteAddress ?? "unknown").trim();
  if (ip.startsWith("::ffff:")) {
    ip = ip.slice(7);
  }
  if (ip === "::1" || ip === "0:0:0:0:0:0:0:1") {
    ip = "127.0.0.1";
  }
  return `wifi_${hashNearbyKey("wifi", ip || "unknown")}`;
};

const generateAnonymousDeviceIdentity = (): {
  deviceId: string;
  deviceCode: string;
  inviteToken: string;
} => {
  const hex = crypto.randomBytes(4).toString("hex");
  const inviteToken = crypto.randomBytes(9).toString("base64url");
  return {
    deviceId: `dev_${hex}`,
    deviceCode: `Device #${hex.slice(0, 4).toUpperCase()}`,
    inviteToken,
  };
};

const getDeviceMatchReason = (
  a: NearbyDeviceState,
  b: NearbyDeviceState
): DeviceMatchReason | null => {
  if (a.socketId === b.socketId) return null;

  // Explicit direct invite link / QR pairing always connects both devices across any network
  if (a.pairedDeviceIds.has(b.deviceId) || b.pairedDeviceIds.has(a.deviceId)) {
    return "direct_invite";
  }

  // If either device entered a custom nearby/hotspot code, only match peers on that exact code
  if (a.roomCodeHash || b.roomCodeHash) {
    if (a.roomCodeHash && a.roomCodeHash === b.roomCodeHash) {
      return "nearby_code";
    }
    return null;
  }

  const sameWifi = a.networkGroupId === b.networkGroupId;
  const sameBtBeacon = Boolean(
    a.bluetoothBeaconHash &&
      b.bluetoothBeaconHash &&
      a.bluetoothBeaconHash === b.bluetoothBeaconHash
  );

  if (sameWifi && sameBtBeacon) return "wifi_and_bluetooth";
  if (sameBtBeacon) return "bluetooth_beacon";
  if (sameWifi) return "same_wifi";
  return null;
};

const serializeNearbyDeviceSelf = (state: NearbyDeviceState) => ({
  deviceId: state.deviceId,
  deviceCode: state.deviceCode,
  deviceType: state.deviceType,
  platformLabel: state.platformLabel,
  bluetoothReady: state.bluetoothReady,
  ...(state.bluetoothBeaconLabel
    ? { bluetoothBeaconLabel: state.bluetoothBeaconLabel }
    : {}),
  ...(state.roomCode ? { roomCode: state.roomCode } : {}),
  inviteToken: state.inviteToken,
  inviteGreeting: state.inviteGreeting,
  joinedAt: state.joinedAt,
});

const sanitizeRttMs = (value: unknown): number | undefined => {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  return Math.min(5000, Math.max(1, Math.round(num)));
};

const getDiscoverablePeersForDevice = (viewer: NearbyDeviceState) => {
  const peers: Array<{
    deviceId: string;
    deviceCode: string;
    deviceType: DeviceFormFactor;
    platformLabel: string;
    bluetoothReady: boolean;
    hasBluetoothBeacon: boolean;
    matchReason: DeviceMatchReason;
    signalBars: 1 | 2 | 3 | 4;
    signalPercent: number;
    proximityTier: "very_close" | "close" | "nearby" | "in_range";
    proximityLabel: string;
    approxDistanceLabel: string;
    approxDistanceMeters: number;
    latencyMs?: number;
    joinedAt: string;
  }> = [];

  nearbyDevicesBySocket.forEach((candidate) => {
    const matchReason = getDeviceMatchReason(viewer, candidate);
    if (!matchReason) return;

    const exactDistanceMeters =
      isValidCoordinate(viewer.latitude, viewer.longitude) &&
      isValidCoordinate(candidate.latitude, candidate.longitude)
        ? getDistance(
            viewer.latitude!,
            viewer.longitude!,
            candidate.latitude!,
            candidate.longitude!
          )
        : undefined;

    const signal = computeDeviceSignalEstimate({
      matchReason,
      sameWifi: viewer.networkGroupId === candidate.networkGroupId,
      viewerRttMs: viewer.rttMs,
      peerRttMs: candidate.rttMs,
      exactDistanceMeters,
    });

    peers.push({
      deviceId: candidate.deviceId,
      deviceCode: candidate.deviceCode,
      deviceType: candidate.deviceType,
      platformLabel: candidate.platformLabel,
      bluetoothReady: candidate.bluetoothReady,
      hasBluetoothBeacon: Boolean(candidate.bluetoothBeaconHash),
      matchReason,
      signalBars: signal.signalBars,
      signalPercent: signal.signalPercent,
      proximityTier: signal.proximityTier,
      proximityLabel: signal.proximityLabel,
      approxDistanceLabel: signal.approxDistanceLabel,
      approxDistanceMeters: signal.approxDistanceMeters,
      ...(signal.latencyMs !== undefined ? { latencyMs: signal.latencyMs } : {}),
      joinedAt: candidate.joinedAt,
    });
  });

  // Sort closest / strongest signal first so users immediately identify who is closest
  return peers.sort((a, b) => {
    if (b.signalPercent !== a.signalPercent) {
      return b.signalPercent - a.signalPercent;
    }
    if (a.approxDistanceMeters !== b.approxDistanceMeters) {
      return a.approxDistanceMeters - b.approxDistanceMeters;
    }
    return new Date(b.joinedAt).getTime() - new Date(a.joinedAt).getTime();
  });
};

const emitPeersToSocket = (state: NearbyDeviceState) => {
  io.to(state.socketId).emit(
    "nearby-devices:peers",
    getDiscoverablePeersForDevice(state)
  );
};

const broadcastNearbyDeviceUpdates = (
  affectedStates: Array<NearbyDeviceState | undefined>
) => {
  const notifiedSockets = new Set<string>();
  const validAffected = affectedStates.filter(
    (s): s is NearbyDeviceState => Boolean(s)
  );
  if (validAffected.length === 0) return;

  nearbyDevicesBySocket.forEach((candidate) => {
    const isAffected = validAffected.some(
      (changed) =>
        changed.socketId === candidate.socketId ||
        changed.networkGroupId === candidate.networkGroupId ||
        changed.pairedDeviceIds.has(candidate.deviceId) ||
        candidate.pairedDeviceIds.has(changed.deviceId) ||
        (changed.roomCodeHash && changed.roomCodeHash === candidate.roomCodeHash) ||
        (changed.bluetoothBeaconHash &&
          changed.bluetoothBeaconHash === candidate.bluetoothBeaconHash)
    );
    if (isAffected && !notifiedSockets.has(candidate.socketId)) {
      notifiedSockets.add(candidate.socketId);
      emitPeersToSocket(candidate);
    }
  });
};

const detachNearbyDevicePairings = (leaving: NearbyDeviceState) => {
  nearbyDevicesBySocket.forEach((candidate) => {
    candidate.pairedDeviceIds.delete(leaving.deviceId);
    candidate.greetedDeviceIds.delete(leaving.deviceId);
  });
};

const checkNearbyDeviceRateLimit = (socketId: string): boolean => {
  const now = Date.now();
  const windowMs = 10_000;
  const maxMsgs = 20;
  const timestamps = (nearbyDeviceRateWindow.get(socketId) ?? []).filter(
    (ts) => now - ts < windowMs
  );
  if (timestamps.length >= maxMsgs) {
    nearbyDeviceRateWindow.set(socketId, timestamps);
    return false;
  }
  timestamps.push(now);
  nearbyDeviceRateWindow.set(socketId, timestamps);
  return true;
};

// ─── Server-Side Session Token Auth ────────────────────────────────────────
const tokenHashToUserKey = new Map<string, string>();
const userKeyToTokenHash = new Map<string, string>();

const hashSessionToken = (token: string): string =>
  crypto.createHash("sha256").update(token).digest("hex");

const issueSessionToken = (usernameKey: string): string => {
  const prevHash = userKeyToTokenHash.get(usernameKey);
  if (prevHash) {
    tokenHashToUserKey.delete(prevHash);
  }
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashSessionToken(rawToken);
  tokenHashToUserKey.set(tokenHash, usernameKey);
  userKeyToTokenHash.set(usernameKey, tokenHash);
  return rawToken;
};

const resolveTokenUserKey = (token: string | undefined): string | null => {
  if (!token || typeof token !== "string") return null;
  const trimmed = token.trim();
  if (trimmed.length < 32 || trimmed.length > 256) return null;
  const hash = hashSessionToken(trimmed);
  return tokenHashToUserKey.get(hash) ?? null;
};

const extractBearerToken = (req: express.Request): string | undefined => {
  const header = req.headers.authorization;
  if (!header || typeof header !== "string") return undefined;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim();
};

const getAuthenticatedUserKey = (req: express.Request): string | null =>
  resolveTokenUserKey(extractBearerToken(req));

// Protect seeded demo handles with internal server-only hashes so unauthenticated callers cannot hijack them
for (const demoUser of inMemoryUsers) {
  issueSessionToken(demoUser.usernameKey);
}

const notifyNearby = (updatedUser: StoredUser) => {
  connectedUsers.forEach((data, socketId) => {
    if (data.usernameKey === updatedUser.usernameKey) return;
    if (isBlockedBetween(data.usernameKey, updatedUser.usernameKey)) return;
    const dist = getDistance(
      data.lat,
      data.lng,
      updatedUser.location.coordinates[1],
      updatedUser.location.coordinates[0]
    );
    // Mutual-radius rule: both observer and updated user must be within each other's radius
    if (dist <= data.radius && dist <= clampRadius(updatedUser.radius)) {
      const publicGender = getPublicGenderIfVisible(updatedUser);
      io.to(socketId).emit("nearby_change", {
        type: "update",
        user: {
          username: updatedUser.username,
          isAnonymous: updatedUser.isAnonymous,
          vibe: updatedUser.vibe,
          activityTags: updatedUser.activityTags || [],
          ...(updatedUser.dailyStreak && updatedUser.dailyStreak > 0
            ? { dailyStreak: updatedUser.dailyStreak }
            : {}),
          ...(publicGender ? { gender: publicGender } : {}),
          bio: updatedUser.isAnonymous ? "" : updatedUser.bio,
          isVisible: updatedUser.isVisible,
          distance: Math.round(dist),
        },
      });
    }
  });
};

function buildLocalAssistantReply(
  message: string,
  username: string,
  nearbyUsers: Array<{ username: string; bio: string; distance: number }>
): string {
  const lower = message.toLowerCase();

  if (lower.includes("anonymous") || lower.includes("privacy") || lower.includes("visible")) {
    return "In Anonymous Mode, only your approximate distance and ephemeral session handle are shared—no real name, bio, or social IDs are exposed. You can also chat anonymously in the Nearby Lounge or start a private 1-on-1 whisper.";
  }

  if (lower.includes("reel") || lower.includes("photo") || lower.includes("upload")) {
    return "Open the Photos or Reels tab (or tap + Post in the top bar) to share a photo from your device or build a vertical Campus Reel using either a short video clip or animated photo slides.";
  }

  if (lower.includes("map") || lower.includes("radius") || lower.includes("range")) {
    return "Use the interactive campus map to see nearby people and photo/reel drops inside your radius circle. Adjust the slider (10m–500m) to expand or tighten your radar.";
  }

  if (nearbyUsers.length === 0) {
    return `Hi ${username || "there"}! Nobody else is visible inside your current radius right now. Try expanding the slider up to 500m or posting in the Nearby Lounge.`;
  }

  const summary = nearbyUsers
    .slice(0, 5)
    .map((u) => `• ${u.username} (${u.distance}m)${u.bio ? `: ${u.bio}` : ""}`)
    .join("\n");

  return `There ${nearbyUsers.length === 1 ? "is 1 person" : `are ${nearbyUsers.length} people`} nearby:\n${summary}`;
}

// ─── API Endpoints ─────────────────────────────────────────────────────────
app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "CampusRadius API" });
});

app.post("/api/session", (req, res) => {
  const trimmedUsername = sanitizeString(req.body?.username, 64);
  if (!trimmedUsername) {
    return res.status(400).json({ error: "username or anonymous handle is required" });
  }
  const usernameKey = trimmedUsername.toLowerCase();
  const isClaimed = userKeyToTokenHash.has(usernameKey);
  const authedKey = getAuthenticatedUserKey(req);

  if (isClaimed) {
    if (!authedKey) {
      return res.status(401).json({ error: "Session token required for this handle" });
    }
    if (authedKey !== usernameKey) {
      return res.status(403).json({ error: "Handle is already claimed by another session" });
    }
    return res.json({ username: trimmedUsername, authenticated: true });
  }

  const sessionToken = issueSessionToken(usernameKey);
  return res.status(201).json({ username: trimmedUsername, sessionToken });
});

app.post("/api/update-location", async (req, res) => {
  const {
    username,
    bio,
    vibe,
    activityTags,
    dailyStreak,
    gender,
    isAnonymous,
    socialLinks,
    latitude,
    longitude,
    radius,
    isVisible,
  } = req.body ?? {};

  const trimmedUsername = sanitizeString(username, 64);
  if (!trimmedUsername) {
    return res.status(400).json({ error: "username or anonymous handle is required" });
  }

  if (!isValidCoordinate(latitude, longitude)) {
    return res.status(400).json({ error: "Valid latitude and longitude are required" });
  }

  const usernameKey = trimmedUsername.toLowerCase();
  const isClaimed = userKeyToTokenHash.has(usernameKey);
  const authedKey = getAuthenticatedUserKey(req);

  let issuedToken: string | undefined;
  if (isClaimed) {
    if (!authedKey) {
      return res.status(401).json({ error: "Authentication required to update this profile" });
    }
    if (authedKey !== usernameKey) {
      return res.status(403).json({ error: "Cannot overwrite another user's profile or location" });
    }
  } else {
    issuedToken = issueSessionToken(usernameKey);
  }

  const safeRadius = clampRadius(radius);
  const safeAnon = Boolean(isAnonymous);
  const safeBio = safeAnon ? "" : sanitizeString(bio, 300);
  const safeVibe = sanitizeString(vibe, 40);
  const safeActivityTags = sanitizeActivityTags(activityTags, safeVibe);
  const effectiveVibe = Array.isArray(activityTags) ? safeActivityTags[0] || "" : safeVibe;
  const safeDailyStreak = sanitizeDailyStreak(dailyStreak);
  const safeGender = sanitizeGender(gender);

  const safeSocialLinks: SocialLinks | undefined =
    !safeAnon && socialLinks && typeof socialLinks === "object" && !Array.isArray(socialLinks)
      ? {
          instagram: sanitizeString(socialLinks.instagram, 100) || undefined,
          linkedin: sanitizeString(socialLinks.linkedin, 200) || undefined,
          github: sanitizeString(socialLinks.github, 100) || undefined,
          facebook: sanitizeString(socialLinks.facebook, 200) || undefined,
          twitter: sanitizeString(socialLinks.twitter, 100) || undefined,
          phone: sanitizeString(socialLinks.phone, 32) || undefined,
        }
      : undefined;

  try {
    const userData: StoredUser = {
      username: trimmedUsername,
      usernameKey,
      bio: safeBio,
      vibe: effectiveVibe,
      activityTags: safeActivityTags,
      dailyStreak: safeDailyStreak,
      gender: safeGender,
      isAnonymous: safeAnon,
      socialLinks: safeSocialLinks,
      isVisible: Boolean(isVisible),
      isOnline: true,
      radius: safeRadius,
      location: {
        type: "Point",
        coordinates: [longitude, latitude],
      },
      lastActive: new Date(),
    };

    const isMongoConnected = mongoose.connection.readyState === 1;

    if (MONGODB_URI && !isPlaceholder && isMongoConnected) {
      await UserModel.findOneAndUpdate(
        { usernameKey },
        { $set: userData },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
    } else {
      const existingIdx = inMemoryUsers.findIndex((u) => u.usernameKey === usernameKey);
      if (existingIdx >= 0) {
        inMemoryUsers[existingIdx] = {
          ...inMemoryUsers[existingIdx],
          ...userData,
          isDemo: false,
        };
      } else {
        inMemoryUsers.push(userData);
      }
    }

    notifyNearby(userData);
    return res.json(issuedToken ? { success: true, sessionToken: issuedToken } : { success: true });
  } catch (error) {
    console.error("update-location error:", error);
    return res.status(500).json({ error: "Failed to update location" });
  }
});

// Presence-only-while-open: explicitly mark user offline when tab/app is backgrounded or closed
app.post("/api/presence/offline", async (req, res) => {
  const trimmedUsername = sanitizeString(req.body?.username, 64);
  if (!trimmedUsername) {
    return res.status(400).json({ error: "username is required" });
  }
  const usernameKey = trimmedUsername.toLowerCase();
  const bodyToken =
    typeof req.body?.sessionToken === "string" ? req.body.sessionToken : undefined;
  const authedKey = getAuthenticatedUserKey(req) ?? resolveTokenUserKey(bodyToken);

  if (!authedKey) {
    return res.status(401).json({ error: "Authentication required to update presence" });
  }
  if (authedKey !== usernameKey) {
    return res.status(403).json({ error: "Cannot change another user's presence" });
  }

  try {
    await markUserOffline(usernameKey);
    return res.json({ success: true, online: false });
  } catch (error) {
    console.error("presence/offline error:", error);
    return res.status(500).json({ error: "Failed to mark user offline" });
  }
});

app.post("/api/nearby", async (req, res) => {
  const { latitude, longitude, radius, username } = req.body ?? {};

  if (!isValidCoordinate(latitude, longitude)) {
    return res.status(400).json({ error: "Valid latitude and longitude are required" });
  }

  const safeRadius = clampRadius(radius);
  const authedKey = getAuthenticatedUserKey(req);
  const currentUsernameKey = authedKey || sanitizeString(username, 64).toLowerCase();

  try {
    const presenceCutoff = new Date(Date.now() - PRESENCE_TTL_MS);
    const isMongoConnected = mongoose.connection.readyState === 1;

    if (MONGODB_URI && !isPlaceholder && isMongoConnected) {
      const geoResults = await UserModel.aggregate([
        {
          $geoNear: {
            near: { type: "Point", coordinates: [longitude, latitude] },
            distanceField: "distance",
            maxDistance: safeRadius,
            query: {
              isVisible: true,
              isOnline: { $ne: false },
              lastActive: { $gte: presenceCutoff },
              ...(currentUsernameKey ? { usernameKey: { $ne: currentUsernameKey } } : {}),
            },
            spherical: true,
          },
        },
        {
          $match: {
            $expr: {
              $lte: ["$distance", { $ifNull: ["$radius", 100] }],
            },
          },
        },
      ]);

      return res.json(
        geoResults
          .filter((u) => {
            const candidateKey = typeof u.usernameKey === "string" ? u.usernameKey : String(u.username || "").toLowerCase();
            if (authedKey && isBlockedBetween(authedKey, candidateKey)) return false;
            const dist = Math.round(u.distance);
            return dist <= safeRadius && dist <= clampRadius(u.radius);
          })
          .map((u) => {
            const anon = Boolean(u.isAnonymous);
            const publicGender = getPublicGenderIfVisible({
              gender: u.gender,
              isVisible: Boolean(u.isVisible),
              isOnline: u.isOnline,
              lastActive: u.lastActive,
              isDemo: false,
            });
            return {
              username: u.username,
              isAnonymous: anon,
              vibe: u.vibe || "",
              activityTags:
                Array.isArray(u.activityTags) && u.activityTags.length > 0
                  ? u.activityTags
                  : u.vibe
                  ? [u.vibe]
                  : [],
              ...(u.dailyStreak && u.dailyStreak > 0 ? { dailyStreak: u.dailyStreak } : {}),
              ...(publicGender ? { gender: publicGender } : {}),
              fullName: anon ? undefined : u.fullName,
              bio: anon ? "" : u.bio || "",
              instagram: anon ? undefined : u.instagram,
              facebook: anon ? undefined : u.facebook,
              course: anon ? undefined : u.course,
              interests: anon ? ["Anonymous"] : u.interests || [],
              distance: Math.round(u.distance),
              latitude: u.location?.coordinates?.[1],
              longitude: u.location?.coordinates?.[0],
            };
          })
      );
    }

    const nearby = inMemoryUsers
      .filter((u) => isUserCurrentlyVisibleNearby(u))
      .filter((u) => !currentUsernameKey || u.usernameKey !== currentUsernameKey)
      .filter((u) => !authedKey || !isBlockedBetween(authedKey, u.usernameKey))
      .map((u) => {
        const anon = Boolean(u.isAnonymous);
        const publicGender = getPublicGenderIfVisible(u);
        const distance = Math.round(
          getDistance(latitude, longitude, u.location.coordinates[1], u.location.coordinates[0])
        );
        return {
          targetRadius: clampRadius(u.radius),
          payload: {
            username: u.username,
            isAnonymous: anon,
            vibe: u.vibe || "",
            activityTags:
              Array.isArray(u.activityTags) && u.activityTags.length > 0
                ? u.activityTags
                : u.vibe
                ? [u.vibe]
                : [],
            ...(u.dailyStreak && u.dailyStreak > 0 ? { dailyStreak: u.dailyStreak } : {}),
            ...(publicGender ? { gender: publicGender } : {}),
            fullName: anon ? undefined : u.fullName,
            bio: anon ? "" : u.bio || "",
            instagram: anon ? undefined : u.instagram,
            facebook: anon ? undefined : u.facebook,
            course: anon ? undefined : u.course,
            interests: anon ? u.interests || ["Anonymous"] : u.interests || [],
            distance,
            latitude: u.location.coordinates[1],
            longitude: u.location.coordinates[0],
          },
        };
      })
      // Mutual-radius rule: both requester and target must be within each other's radius
      .filter((entry) => entry.payload.distance <= safeRadius && entry.payload.distance <= entry.targetRadius)
      .map((entry) => entry.payload)
      .sort((a, b) => a.distance - b.distance);

    return res.json(nearby);
  } catch (error) {
    console.error("nearby error:", error);
    return res.status(500).json({ error: "Failed to fetch nearby users" });
  }
});

// ─── Peer Blocking Management (Server-Authoritative) ───────────────────────
app.get("/api/blocks/:me", async (req, res) => {
  const meKey = sanitizeString(req.params.me, 64).toLowerCase();
  if (!meKey) {
    return res.status(400).json({ error: "Invalid user handle" });
  }

  const authedKey = getAuthenticatedUserKey(req);
  if (!authedKey) {
    return res.status(401).json({ error: "Authentication required to read blocked peers" });
  }
  if (authedKey !== meKey) {
    return res.status(403).json({ error: "Not authorized to view another user's blocked peers" });
  }

  try {
    const isMongoConnected = mongoose.connection.readyState === 1;
    if (MONGODB_URI && !isPlaceholder && isMongoConnected) {
      const docs = await BlockModel.find({ blockerKey: meKey }).sort({ blockedAt: -1 }).lean();
      const map = new Map<string, StoredBlockEntry>();
      for (const doc of docs) {
        map.set(doc.targetKey, {
          username: doc.targetUsername,
          usernameKey: doc.targetKey,
          blockedAt: new Date(doc.blockedAt).toISOString(),
        });
      }
      blockedUsersByBlockerKey.set(meKey, map);
    }
    return res.json({ blocked: getBlockedListForUser(meKey) });
  } catch (error) {
    console.error("get blocks error:", error);
    return res.status(500).json({ error: "Failed to fetch blocked peers" });
  }
});

app.post("/api/blocks", async (req, res) => {
  const safeUsername = sanitizeString(req.body?.username, 64);
  const safeTarget = sanitizeString(req.body?.target, 64);

  if (!safeUsername || !safeTarget) {
    return res.status(400).json({ error: "username and target peer are required" });
  }

  const meKey = safeUsername.toLowerCase();
  const targetKey = safeTarget.toLowerCase();

  const authedKey = getAuthenticatedUserKey(req);
  if (!authedKey) {
    return res.status(401).json({ error: "Authentication required to block a peer" });
  }
  if (authedKey !== meKey) {
    return res.status(403).json({ error: "Cannot manage blocked peers for another user" });
  }
  if (meKey === targetKey) {
    return res.status(400).json({ error: "You cannot block yourself" });
  }

  const canonicalTargetName = getDisplayNameForKey(targetKey) === targetKey
    ? safeTarget
    : getDisplayNameForKey(targetKey);
  const entry: StoredBlockEntry = {
    username: canonicalTargetName,
    usernameKey: targetKey,
    blockedAt: new Date().toISOString(),
  };

  try {
    let map = blockedUsersByBlockerKey.get(meKey);
    if (!map) {
      map = new Map<string, StoredBlockEntry>();
      blockedUsersByBlockerKey.set(meKey, map);
    }
    if (!map.has(targetKey)) {
      map.set(targetKey, entry);
    }

    const isMongoConnected = mongoose.connection.readyState === 1;
    if (MONGODB_URI && !isPlaceholder && isMongoConnected) {
      await BlockModel.findOneAndUpdate(
        { blockerKey: meKey, targetKey },
        {
          $setOnInsert: {
            blockerKey: meKey,
            targetUsername: entry.username,
            targetKey,
            blockedAt: new Date(entry.blockedAt),
          },
        },
        { upsert: true, new: true }
      );
    }

    const blockedUsers = getBlockedListForUser(meKey);
    const blockerDisplayName = getDisplayNameForKey(meKey) === meKey ? safeUsername : getDisplayNameForKey(meKey);

    // Sync across blocker's open tabs
    io.to(`user:${meKey}`).emit("blocks:updated", { blocked: blockedUsers });

    // Silently remove the blocker from the target's live map/list and DM sidebar (privacy-preserving)
    io.to(`user:${targetKey}`).emit("nearby_change", {
      type: "offline",
      username: blockerDisplayName,
    });
    io.to(`user:${targetKey}`).emit("peer:unavailable", {
      username: blockerDisplayName,
    });

    const saved = map.get(targetKey) ?? entry;
    return res.status(201).json({
      success: true,
      blocked: { username: saved.username, blockedAt: saved.blockedAt },
      blockedUsers,
    });
  } catch (error) {
    console.error("post blocks error:", error);
    return res.status(500).json({ error: "Failed to block peer" });
  }
});

app.delete("/api/blocks/:me/:target", async (req, res) => {
  const meKey = sanitizeString(req.params.me, 64).toLowerCase();
  const targetKey = sanitizeString(req.params.target, 64).toLowerCase();

  if (!meKey || !targetKey) {
    return res.status(400).json({ error: "Invalid user or target handle" });
  }

  const authedKey = getAuthenticatedUserKey(req);
  if (!authedKey) {
    return res.status(401).json({ error: "Authentication required to unblock a peer" });
  }
  if (authedKey !== meKey) {
    return res.status(403).json({ error: "Cannot manage blocked peers for another user" });
  }

  try {
    blockedUsersByBlockerKey.get(meKey)?.delete(targetKey);

    const isMongoConnected = mongoose.connection.readyState === 1;
    if (MONGODB_URI && !isPlaceholder && isMongoConnected) {
      await BlockModel.deleteOne({ blockerKey: meKey, targetKey });
    }

    const blockedUsers = getBlockedListForUser(meKey);
    io.to(`user:${meKey}`).emit("blocks:updated", { blocked: blockedUsers });

    return res.json({ success: true, blockedUsers });
  } catch (error) {
    console.error("delete blocks error:", error);
    return res.status(500).json({ error: "Failed to unblock peer" });
  }
});

// ─── Anonymous Nearby Lounge (Location-Based Group Chat) ───────────────────
app.get("/api/lounge-messages", (req, res) => {
  const lat = Number(req.query.latitude);
  const lng = Number(req.query.longitude);
  const radius = clampRadius(Number(req.query.radius || 500));
  const authedKey = getAuthenticatedUserKey(req);

  const hasCoords = isValidCoordinate(lat, lng);
  const result = loungeMessages
    .filter((m) => !authedKey || !isBlockedBetween(authedKey, m.senderAlias.toLowerCase()))
    .map((m) => ({
      ...m,
      distance: hasCoords ? Math.round(getDistance(lat, lng, m.latitude, m.longitude)) : undefined,
    }))
    .filter((m) => !hasCoords || (m.distance !== undefined && m.distance <= Math.max(radius, 500)))
    .slice(-80);

  return res.json(result);
});

app.post("/api/lounge-messages", (req, res) => {
  const { senderAlias, isAnonymous, text, photoDataUrl, latitude, longitude } = req.body ?? {};
  const safeAlias = sanitizeString(senderAlias, 64) || "Anonymous";
  const safeText = sanitizeString(text, 800);
  const safePhoto = validateMediaDataUrl(photoDataUrl, false);

  if (!safeText && !safePhoto) {
    return res.status(400).json({ error: "Message text or photo is required" });
  }
  if (!isValidCoordinate(latitude, longitude)) {
    return res.status(400).json({ error: "Valid coordinates are required" });
  }

  const msg: StoredLoungeMessage = {
    id: crypto.randomUUID(),
    senderAlias: safeAlias,
    isAnonymous: Boolean(isAnonymous),
    text: safeText,
    photoDataUrl: safePhoto,
    latitude,
    longitude,
    timestamp: new Date().toISOString(),
  };

  loungeMessages.push(msg);
  if (loungeMessages.length > 200) {
    loungeMessages.splice(0, loungeMessages.length - 200);
  }

  io.to("campus:lounge").emit("lounge:message", msg);
  return res.status(201).json(msg);
});

// ─── 1-on-1 Anonymous Direct Whispers (One-Message Opener + Unlock on Reply) ─
app.get("/api/dm-threads/:me", (req, res) => {
  const meKey = sanitizeString(req.params.me, 64).toLowerCase();
  if (!meKey) {
    return res.status(400).json({ error: "Invalid user handle" });
  }

  const authedKey = getAuthenticatedUserKey(req);
  if (!authedKey) {
    return res.status(401).json({ error: "Authentication required to read threads" });
  }
  if (authedKey !== meKey) {
    return res.status(403).json({ error: "Not authorized to view another user's threads" });
  }

  const peerDisplayByKey = new Map<string, string>();
  for (const m of directMessages) {
    if (m.fromKey === meKey) {
      peerDisplayByKey.set(m.toKey, m.to);
    } else if (m.toKey === meKey) {
      peerDisplayByKey.set(m.fromKey, m.from);
    }
  }

  const summaries = Array.from(peerDisplayByKey.entries())
    .filter(([peerKey]) => !isBlockedBetween(meKey, peerKey))
    .map(([peerKey, peerName]) => {
      const meta = getDmThreadMeta(meKey, peerKey);
      const peerGender = lookupPublicGenderByKey(peerKey);
      const isIncomingOpener =
        meta.status === "pending_reply" && meta.openerByKey !== meKey;
      const canSend =
        meta.status === "unlocked" ||
        meta.status === "none" ||
        (meta.status === "pending_reply" && meta.openerByKey !== meKey);
      return {
        peer: peerName,
        ...(peerGender ? { peerGender } : {}),
        status: meta.status,
        openerBy: meta.openerBy,
        isIncomingOpener,
        canSend,
        lastMessage: meta.lastMessage?.text || (meta.lastMessage?.photoDataUrl ? "Photo" : ""),
        lastTimestamp: meta.lastMessage?.timestamp || "",
        messageCount: meta.messageCount,
      };
    })
    .sort((a, b) => new Date(b.lastTimestamp).getTime() - new Date(a.lastTimestamp).getTime());

  return res.json(summaries);
});

app.get("/api/dm/:peer/:me", (req, res) => {
  const peerKey = sanitizeString(req.params.peer, 64).toLowerCase();
  const meKey = sanitizeString(req.params.me, 64).toLowerCase();

  if (!peerKey || !meKey) {
    return res.status(400).json({ error: "Invalid chat participants" });
  }

  const authedKey = getAuthenticatedUserKey(req);
  if (!authedKey) {
    return res.status(401).json({ error: "Authentication required to read direct messages" });
  }
  if (authedKey !== meKey && authedKey !== peerKey) {
    return res.status(403).json({ error: "Not authorized to view this conversation" });
  }
  if (isBlockedBetween(meKey, peerKey)) {
    return res.status(403).json({
      error: "This conversation is unavailable.",
      code: "USER_BLOCKED",
    });
  }

  const meta = getDmThreadMeta(meKey, peerKey);
  res.setHeader("X-Thread-Status", meta.status);

  const thread = directMessages
    .filter(
      (m) =>
        (m.fromKey === meKey && m.toKey === peerKey) ||
        (m.fromKey === peerKey && m.toKey === meKey)
    )
    .slice(-100)
    .map(({ fromKey: _fk, toKey: _tk, ...pub }) => pub);

  return res.json(thread);
});

app.post("/api/dm", (req, res) => {
  const { from, to, isAnonymous, text, photoDataUrl } = req.body ?? {};
  const safeFrom = sanitizeString(from, 64);
  const safeTo = sanitizeString(to, 64);
  const safeText = sanitizeString(text, 800);
  const safePhoto = validateMediaDataUrl(photoDataUrl, false);

  if (!safeFrom || !safeTo) {
    return res.status(400).json({ error: "Sender and recipient are required" });
  }
  if (!safeText && !safePhoto) {
    return res.status(400).json({ error: "Message text or photo is required" });
  }

  const fromKey = safeFrom.toLowerCase();
  const toKey = safeTo.toLowerCase();

  const authedKey = getAuthenticatedUserKey(req);
  if (!authedKey) {
    return res.status(401).json({ error: "Authentication required to send direct messages" });
  }
  if (authedKey !== fromKey) {
    return res.status(403).json({ error: "Cannot send direct messages as another user" });
  }
  if (fromKey === toKey) {
    return res.status(400).json({ error: "Cannot send a direct message to yourself" });
  }
  if (isBlockedBetween(fromKey, toKey)) {
    return res.status(403).json({
      error: "Unable to send direct message to this user.",
      code: "USER_BLOCKED",
    });
  }

  // Enforce the one-message anonymous opener ("wave") rule:
  // If an opener was already sent by `fromKey` and the recipient has not replied yet, block follow-ups
  // and do NOT create any notification or disturb the recipient.
  const threadMeta = getDmThreadMeta(fromKey, toKey);
  if (threadMeta.status === "pending_reply" && threadMeta.openerByKey === fromKey) {
    return res.status(403).json({
      error: "You already sent one anonymous opener. Chat unlocks only if they reply.",
      code: "OPENER_PENDING_REPLY",
      threadStatus: "pending_reply",
    });
  }

  let kind: DirectMessageKind;
  let nextStatus: DmThreadStatus;
  if (threadMeta.status === "none") {
    kind = "opener";
    nextStatus = "pending_reply";
  } else if (threadMeta.status === "pending_reply") {
    kind = "reply";
    nextStatus = "unlocked";
  } else {
    kind = "message";
    nextStatus = "unlocked";
  }

  const msg: StoredDirectMessage = {
    id: crypto.randomUUID(),
    from: safeFrom,
    fromKey,
    to: safeTo,
    toKey,
    isAnonymous: Boolean(isAnonymous),
    kind,
    text: safeText,
    photoDataUrl: safePhoto,
    timestamp: new Date().toISOString(),
  };

  directMessages.push(msg);
  if (directMessages.length > 500) {
    directMessages.splice(0, directMessages.length - 500);
  }

  const peerGender = lookupPublicGenderByKey(msg.toKey);
  const fromGender = lookupPublicGenderByKey(msg.fromKey);

  const publicMsg = {
    id: msg.id,
    from: msg.from,
    to: msg.to,
    isAnonymous: msg.isAnonymous,
    ...(fromGender ? { fromGender } : {}),
    ...(peerGender ? { peerGender } : {}),
    kind: msg.kind,
    threadStatus: nextStatus,
    text: msg.text,
    photoDataUrl: msg.photoDataUrl,
    timestamp: msg.timestamp,
  };

  // Create exactly one notification for the recipient (opener or reply)
  createDmNotification(msg);

  io.to(`user:${msg.toKey}`).emit("dm:message", publicMsg);
  io.to(`user:${msg.fromKey}`).emit("dm:message", publicMsg);
  return res.status(201).json(publicMsg);
});

// ─── Notifications (In-App & Browser Alert Feed) ───────────────────────────
app.get("/api/notifications/:me", (req, res) => {
  const meKey = sanitizeString(req.params.me, 64).toLowerCase();
  if (!meKey) {
    return res.status(400).json({ error: "Invalid user handle" });
  }

  const authedKey = getAuthenticatedUserKey(req);
  if (!authedKey) {
    return res.status(401).json({ error: "Authentication required to read notifications" });
  }
  if (authedKey !== meKey) {
    return res.status(403).json({ error: "Not authorized to view another user's notifications" });
  }

  const items = (notificationsByUserKey.get(meKey) ?? [])
    .filter((n) => !isBlockedBetween(meKey, n.from.toLowerCase()))
    .map(({ recipientKey: _rk, ...pub }) => {
      const fromGender = lookupPublicGenderByKey(pub.from.toLowerCase());
      return {
        ...pub,
        ...(fromGender ? { fromGender } : {}),
      };
    });
  const unreadCount = items.filter((n) => !n.read).length;
  return res.json({ notifications: items, unreadCount });
});

app.post("/api/notifications/:me/read", (req, res) => {
  const meKey = sanitizeString(req.params.me, 64).toLowerCase();
  if (!meKey) {
    return res.status(400).json({ error: "Invalid user handle" });
  }

  const authedKey = getAuthenticatedUserKey(req);
  if (!authedKey) {
    return res.status(401).json({ error: "Authentication required to update notifications" });
  }
  if (authedKey !== meKey) {
    return res.status(403).json({ error: "Not authorized to update another user's notifications" });
  }

  const targetId = sanitizeString(req.body?.notificationId, 64);
  const list = notificationsByUserKey.get(meKey) ?? [];
  for (const item of list) {
    if (!targetId || item.id === targetId) {
      item.read = true;
    }
  }
  const unreadCount = list.filter(
    (n) => !n.read && !isBlockedBetween(meKey, n.from.toLowerCase())
  ).length;
  return res.json({ success: true, unreadCount });
});

// ─── Campus Photos & Reels Endpoints ───────────────────────────────────────
app.get("/api/media", (req, res) => {
  const kind = req.query.kind === "photo" || req.query.kind === "reel" ? req.query.kind : undefined;
  const lat = Number(req.query.latitude);
  const lng = Number(req.query.longitude);
  const viewerKey = sanitizeString(req.query.viewer, 64).toLowerCase();
  const authedKey = getAuthenticatedUserKey(req);
  const hasCoords = isValidCoordinate(lat, lng);

  const items = campusMedia
    .filter((item) => !kind || item.kind === kind)
    .filter((item) => !authedKey || !isBlockedBetween(authedKey, item.author.toLowerCase()))
    .map((item) =>
      serializeMediaItem(item, viewerKey, hasCoords ? lat : undefined, hasCoords ? lng : undefined)
    )
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  return res.json(items);
});

app.post("/api/media", (req, res) => {
  const {
    kind,
    author,
    isAnonymous,
    caption,
    spotLabel,
    mediaUrl,
    mediaMime,
    slideUrls,
    reelFilter,
    soundMood,
    latitude,
    longitude,
  } = req.body ?? {};

  if (kind !== "photo" && kind !== "reel") {
    return res.status(400).json({ error: "Media kind must be 'photo' or 'reel'" });
  }
  if (!isValidCoordinate(latitude, longitude)) {
    return res.status(400).json({ error: "Valid coordinates are required" });
  }

  const safeAuthor = sanitizeString(author, 64) || "Anonymous";
  const safeCaption = sanitizeString(caption, 400);
  const safeSpot = sanitizeString(spotLabel, 80) || "Nearby Campus";
  const safeSoundMood = sanitizeString(soundMood, 60);
  const safeFilter: "natural" | "golden" | "film" | "noir" =
    reelFilter === "golden" || reelFilter === "film" || reelFilter === "noir"
      ? reelFilter
      : "natural";

  const validSingleMedia = validateMediaDataUrl(mediaUrl, kind === "reel");
  const validSlides = Array.isArray(slideUrls)
    ? slideUrls
        .slice(0, 5)
        .map((url) => validateMediaDataUrl(url, false))
        .filter((u): u is string => Boolean(u))
    : [];

  if (!validSingleMedia && validSlides.length === 0) {
    return res.status(400).json({
      error: "Please attach a valid PNG, JPG, WebP, GIF photo or MP4/WebM video clip.",
    });
  }

  const newItem: StoredMediaItem = {
    id: crypto.randomUUID(),
    kind,
    author: safeAuthor,
    isAnonymous: Boolean(isAnonymous),
    caption: safeCaption,
    spotLabel: safeSpot,
    mediaUrl: validSingleMedia,
    mediaMime: sanitizeString(mediaMime, 64) || undefined,
    slideUrls: validSlides.length > 0 ? validSlides : undefined,
    reelFilter: kind === "reel" ? safeFilter : undefined,
    soundMood: kind === "reel" ? safeSoundMood || "Original Campus Clip" : undefined,
    latitude,
    longitude,
    likedBy: new Set<string>(),
    comments: [],
    createdAt: new Date().toISOString(),
  };

  campusMedia.unshift(newItem);
  if (campusMedia.length > 80) {
    campusMedia.pop();
  }

  const serialized = serializeMediaItem(newItem, safeAuthor.toLowerCase(), latitude, longitude);
  io.to("campus:lounge").emit("media:created", serialized);
  return res.status(201).json(serialized);
});

app.post("/api/media/:id/like", (req, res) => {
  const id = sanitizeString(req.params.id, 64);
  const viewerKey = sanitizeString(req.body?.viewer, 64).toLowerCase() || "guest";
  const item = campusMedia.find((entry) => entry.id === id);

  if (!item) {
    return res.status(404).json({ error: "Media item not found" });
  }

  if (item.likedBy.has(viewerKey)) {
    item.likedBy.delete(viewerKey);
  } else {
    item.likedBy.add(viewerKey);
  }

  const serialized = serializeMediaItem(item, viewerKey);
  io.to("campus:lounge").emit("media:updated", {
    id: item.id,
    likes: item.likedBy.size,
    comments: item.comments,
  });
  return res.json(serialized);
});

app.post("/api/media/:id/comment", (req, res) => {
  const id = sanitizeString(req.params.id, 64);
  const author = sanitizeString(req.body?.author, 64) || "Anonymous";
  const text = sanitizeString(req.body?.text, 300);
  const isAnonymous = Boolean(req.body?.isAnonymous);

  if (!text) {
    return res.status(400).json({ error: "Comment cannot be empty" });
  }

  const item = campusMedia.find((entry) => entry.id === id);
  if (!item) {
    return res.status(404).json({ error: "Media item not found" });
  }

  item.comments.push({
    id: crypto.randomUUID(),
    author,
    isAnonymous,
    text,
    timestamp: new Date().toISOString(),
  });

  const serialized = serializeMediaItem(item, author.toLowerCase());
  io.to("campus:lounge").emit("media:updated", {
    id: item.id,
    likes: item.likedBy.size,
    comments: item.comments,
  });
  return res.json(serialized);
});

// ─── Campus AI Assistant ───────────────────────────────────────────────────
app.post("/api/chat", async (req, res) => {
  try {
    const { message, username, bio, nearbyUsers = [] } = req.body ?? {};
    const safeMessage = sanitizeString(message, 1000);

    if (!safeMessage) {
      return res.status(400).json({ error: "message is required" });
    }

    const safeUsername = sanitizeString(username, 64);
    const safeBio = sanitizeString(bio, 300);
    const safeNearbyUsers = Array.isArray(nearbyUsers)
      ? nearbyUsers.slice(0, 8).map((user) => ({
          username: sanitizeString(user?.username, 64),
          bio: sanitizeString(user?.bio, 200),
          distance: Number.isFinite(Number(user?.distance)) ? Math.round(Number(user?.distance)) : 0,
        }))
      : [];

    const openRouterKey = process.env.OPENROUTER_API_KEY;
    const openRouterModel = process.env.OPENROUTER_MODEL || "openrouter/free";

    if (!openRouterKey) {
      return res.json({
        reply: buildLocalAssistantReply(safeMessage, safeUsername, safeNearbyUsers),
      });
    }

    const contextLines = safeNearbyUsers.length
      ? safeNearbyUsers
          .map((user) => `${user.username} (${user.distance}m): ${user.bio || "No bio"}`)
          .join("\n")
      : "No nearby users currently available.";

    const prompt = [
      `Current user: ${safeUsername || "Anonymous"}`,
      `Bio: ${safeBio}`,
      `Nearby users:\n${contextLines}`,
      `User message: ${safeMessage}`,
    ].join("\n\n");

    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${openRouterKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": process.env.OPENROUTER_SITE_URL || "http://localhost:3000",
        "X-Title": process.env.OPENROUTER_APP_NAME || "CampusRadius",
      },
      body: JSON.stringify({
        model: openRouterModel,
        messages: [
          {
            role: "system",
            content:
              "You are CampusRadius assistant. Keep replies short, helpful, privacy-first, and focused on anonymous nearby chat, campus map discovery, photos, and reels.",
          },
          { role: "user", content: prompt },
        ],
      }),
    });

    if (!response.ok) {
      return res.json({
        reply: buildLocalAssistantReply(safeMessage, safeUsername, safeNearbyUsers),
      });
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const reply = data?.choices?.[0]?.message?.content?.trim();

    return res.json({
      reply: reply || buildLocalAssistantReply(safeMessage, safeUsername, safeNearbyUsers),
    });
  } catch (error) {
    console.error("chat error:", error);
    return res.status(500).json({ error: "Failed to generate assistant response" });
  }
});

app.get("/api/db-status", (_req, res) => {
  res.json({
    connected: mongoose.connection.readyState === 1,
    mode: mongoose.connection.readyState === 1 ? "cloud" : "preview",
  });
});

app.use("/api/*", (_req, res) => {
  res.status(404).json({ error: "API route not found" });
});

// ─── Socket.IO Real-Time Handler ───────────────────────────────────────────
io.on("connection", (socket) => {
  socket.join("campus:lounge");

  socket.on(
    "register",
    (data: {
      username: string;
      sessionToken?: string;
      lat: number;
      lng: number;
      radius: number;
      isVisible: boolean;
      isAnonymous?: boolean;
    }) => {
      const safeUsername = sanitizeString(data?.username, 64);
      if (!safeUsername || !isValidCoordinate(data?.lat, data?.lng)) return;
      const usernameKey = safeUsername.toLowerCase();
      const authedKey = resolveTokenUserKey(data?.sessionToken);
      if (authedKey === usernameKey) {
        socket.join(`user:${usernameKey}`);
      }
      connectedUsers.set(socket.id, {
        username: safeUsername,
        usernameKey,
        lat: data.lat,
        lng: data.lng,
        radius: clampRadius(data.radius),
        isVisible: Boolean(data.isVisible),
        isAnonymous: Boolean(data.isAnonymous),
      });
    }
  );

  // ─── Anonymous Nearby Devices (Wi-Fi, Bluetooth & Zero-Install Invite) ──
  socket.on(
    "nearby-devices:announce",
    (
      data: {
        deviceType?: DeviceFormFactor;
        platformLabel?: string;
        bluetoothReady?: boolean;
        bluetoothBeaconName?: string;
        roomCode?: string;
        inviteToken?: string;
        inviteGreeting?: string;
        rttMs?: number;
        latitude?: number;
        longitude?: number;
        rotateId?: boolean;
      } = {},
      ack?: (response: {
        ok: boolean;
        self?: ReturnType<typeof serializeNearbyDeviceSelf>;
        peers?: ReturnType<typeof getDiscoverablePeersForDevice>;
        joinedPeerId?: string;
        inviteExpired?: boolean;
        error?: string;
      }) => void
    ) => {
      const previous = nearbyDevicesBySocket.get(socket.id);
      const shouldRotate = !previous || Boolean(data?.rotateId);
      const identity = shouldRotate
        ? generateAnonymousDeviceIdentity()
        : {
            deviceId: previous.deviceId,
            deviceCode: previous.deviceCode,
            inviteToken: previous.inviteToken,
          };

      if (previous && shouldRotate) {
        detachNearbyDevicePairings(previous);
      }

      const networkGroupId = extractSocketNetworkGroupId(
        socket.handshake.headers as Record<string, string | string[] | undefined>,
        socket.handshake.address
      );
      const safeDeviceType = sanitizeDeviceType(data?.deviceType);
      const safePlatformLabel =
        sanitizeString(data?.platformLabel, 40) || "Nearby Device";
      const safeRoomCode = sanitizeRoomCode(data?.roomCode);
      const safeBtLabel = sanitizeString(data?.bluetoothBeaconName, 48);
      const safeBtHash = safeBtLabel
        ? hashNearbyKey("bt", safeBtLabel.toLowerCase())
        : undefined;
      const safeGreeting =
        sanitizeString(data?.inviteGreeting, 200) ||
        previous?.inviteGreeting ||
        DEFAULT_INVITE_GREETING;
      const safeRttMs = sanitizeRttMs(data?.rttMs) ?? previous?.rttMs;
      const hasCoords = isValidCoordinate(data?.latitude, data?.longitude);

      const nextState: NearbyDeviceState = {
        socketId: socket.id,
        deviceId: identity.deviceId,
        deviceCode: identity.deviceCode,
        deviceType: safeDeviceType,
        platformLabel: safePlatformLabel,
        bluetoothReady: Boolean(data?.bluetoothReady),
        bluetoothBeaconHash: safeBtHash,
        bluetoothBeaconLabel: safeBtLabel || undefined,
        roomCode: safeRoomCode,
        roomCodeHash: safeRoomCode
          ? hashNearbyKey("room", safeRoomCode)
          : undefined,
        inviteToken: identity.inviteToken,
        inviteGreeting: safeGreeting,
        pairedDeviceIds: shouldRotate
          ? new Set<string>()
          : new Set(previous?.pairedDeviceIds ?? []),
        greetedDeviceIds: shouldRotate
          ? new Set<string>()
          : new Set(previous?.greetedDeviceIds ?? []),
        networkGroupId,
        rttMs: safeRttMs,
        latitude: hasCoords ? Number(data?.latitude) : previous?.latitude,
        longitude: hasCoords ? Number(data?.longitude) : previous?.longitude,
        joinedAt: previous?.joinedAt ?? new Date().toISOString(),
        lastSeenAt: Date.now(),
      };

      let joinedPeer: NearbyDeviceState | undefined;
      let inviteExpired = false;
      const incomingToken = sanitizeInviteToken(data?.inviteToken);
      if (incomingToken) {
        nearbyDevicesBySocket.forEach((candidate) => {
          if (
            candidate.socketId !== socket.id &&
            candidate.inviteToken === incomingToken
          ) {
            joinedPeer = candidate;
          }
        });

        if (joinedPeer) {
          nextState.pairedDeviceIds.add(joinedPeer.deviceId);
          joinedPeer.pairedDeviceIds.add(nextState.deviceId);
        } else {
          inviteExpired = true;
        }
      }

      nearbyDevicesBySocket.set(socket.id, nextState);
      broadcastNearbyDeviceUpdates([previous, nextState, joinedPeer]);

      const peers = getDiscoverablePeersForDevice(nextState);
      const self = serializeNearbyDeviceSelf(nextState);
      socket.emit("nearby-devices:self", self);

      // Deliver host's instant "Hi" opener once when a guest scans/opens their zero-install invite link
      if (joinedPeer && !joinedPeer.greetedDeviceIds.has(nextState.deviceId)) {
        joinedPeer.greetedDeviceIds.add(nextState.deviceId);
        const openerMsg = {
          id: crypto.randomUUID(),
          scope: "direct" as const,
          fromDeviceId: joinedPeer.deviceId,
          fromDeviceCode: joinedPeer.deviceCode,
          fromDeviceType: joinedPeer.deviceType,
          fromPlatformLabel: joinedPeer.platformLabel,
          toDeviceId: nextState.deviceId,
          text: joinedPeer.inviteGreeting || DEFAULT_INVITE_GREETING,
          timestamp: new Date().toISOString(),
        };
        socket.emit("nearby-devices:chat:message", openerMsg);
        io.to(joinedPeer.socketId).emit("nearby-devices:chat:message", openerMsg);
      }

      if (typeof ack === "function") {
        ack({
          ok: true,
          self,
          peers,
          ...(joinedPeer ? { joinedPeerId: joinedPeer.deviceId } : {}),
          ...(inviteExpired ? { inviteExpired: true } : {}),
        });
      }
    }
  );

  socket.on(
    "nearby-devices:update-greeting",
    (
      data: { greeting?: string } = {},
      ack?: (response: {
        ok: boolean;
        inviteGreeting?: string;
        inviteToken?: string;
        error?: string;
      }) => void
    ) => {
      const current = nearbyDevicesBySocket.get(socket.id);
      if (!current) {
        ack?.({ ok: false, error: "Device session not active" });
        return;
      }
      const nextGreeting =
        sanitizeString(data?.greeting, 200) || DEFAULT_INVITE_GREETING;
      current.inviteGreeting = nextGreeting;
      socket.emit("nearby-devices:self", serializeNearbyDeviceSelf(current));
      ack?.({
        ok: true,
        inviteGreeting: current.inviteGreeting,
        inviteToken: current.inviteToken,
      });
    }
  );

  socket.on(
    "nearby-devices:scan",
    (
      ack?: (response: {
        ok: boolean;
        peers?: ReturnType<typeof getDiscoverablePeersForDevice>;
        error?: string;
      }) => void
    ) => {
      const current = nearbyDevicesBySocket.get(socket.id);
      if (!current) {
        if (typeof ack === "function") {
          ack({ ok: false, error: "Announce device before scanning" });
        }
        return;
      }
      current.lastSeenAt = Date.now();
      const peers = getDiscoverablePeersForDevice(current);
      socket.emit("nearby-devices:peers", peers);
      if (typeof ack === "function") {
        ack({ ok: true, peers });
      }
    }
  );

  socket.on(
    "nearby-devices:ping",
    (ack?: (response: { ok: boolean; serverTime: number }) => void) => {
      if (typeof ack === "function") {
        ack({ ok: true, serverTime: Date.now() });
      }
    }
  );

  socket.on(
    "nearby-devices:telemetry",
    (
      data: { rttMs?: number; latitude?: number; longitude?: number } = {},
      ack?: (response: {
        ok: boolean;
        peers?: ReturnType<typeof getDiscoverablePeersForDevice>;
      }) => void
    ) => {
      const current = nearbyDevicesBySocket.get(socket.id);
      if (!current) {
        ack?.({ ok: false });
        return;
      }

      const nextRtt = sanitizeRttMs(data?.rttMs);
      const hasCoords = isValidCoordinate(data?.latitude, data?.longitude);
      let changed = false;

      if (nextRtt !== undefined && (current.rttMs === undefined || Math.abs(current.rttMs - nextRtt) >= 8)) {
        current.rttMs = nextRtt;
        changed = true;
      }
      if (hasCoords) {
        const nextLat = Number(data?.latitude);
        const nextLng = Number(data?.longitude);
        if (current.latitude !== nextLat || current.longitude !== nextLng) {
          current.latitude = nextLat;
          current.longitude = nextLng;
          changed = true;
        }
      }
      current.lastSeenAt = Date.now();

      if (changed) {
        broadcastNearbyDeviceUpdates([current]);
      }

      const peers = getDiscoverablePeersForDevice(current);
      ack?.({ ok: true, peers });
    }
  );

  socket.on(
    "nearby-devices:chat:send",
    (
      data: { targetDeviceId?: string; text?: string } = {},
      ack?: (response: {
        ok: boolean;
        message?: {
          id: string;
          scope: "direct" | "broadcast";
          fromDeviceId: string;
          fromDeviceCode: string;
          fromDeviceType: DeviceFormFactor;
          fromPlatformLabel: string;
          toDeviceId: string;
          text: string;
          timestamp: string;
        };
        error?: string;
      }) => void
    ) => {
      const sender = nearbyDevicesBySocket.get(socket.id);
      if (!sender) {
        ack?.({ ok: false, error: "Start nearby device scan before chatting" });
        return;
      }
      if (!checkNearbyDeviceRateLimit(socket.id)) {
        ack?.({ ok: false, error: "Too many messages sent. Please wait a moment." });
        return;
      }

      const safeText = sanitizeString(data?.text, 500);
      if (!safeText) {
        ack?.({ ok: false, error: "Message text cannot be empty" });
        return;
      }

      const targetDeviceId = sanitizeString(data?.targetDeviceId, 48);
      if (!targetDeviceId) {
        ack?.({ ok: false, error: "Target device is required" });
        return;
      }

      if (targetDeviceId === "broadcast") {
        const message = {
          id: crypto.randomUUID(),
          scope: "broadcast" as const,
          fromDeviceId: sender.deviceId,
          fromDeviceCode: sender.deviceCode,
          fromDeviceType: sender.deviceType,
          fromPlatformLabel: sender.platformLabel,
          toDeviceId: "broadcast",
          text: safeText,
          timestamp: new Date().toISOString(),
        };

        socket.emit("nearby-devices:chat:message", message);
        nearbyDevicesBySocket.forEach((candidate) => {
          if (getDeviceMatchReason(sender, candidate)) {
            io.to(candidate.socketId).emit("nearby-devices:chat:message", message);
          }
        });
        ack?.({ ok: true, message });
        return;
      }

      if (targetDeviceId === sender.deviceId) {
        ack?.({ ok: false, error: "Cannot message your own device" });
        return;
      }

      let targetDevice: NearbyDeviceState | undefined;
      nearbyDevicesBySocket.forEach((candidate) => {
        if (candidate.deviceId === targetDeviceId) {
          targetDevice = candidate;
        }
      });

      if (!targetDevice || !getDeviceMatchReason(sender, targetDevice)) {
        ack?.({
          ok: false,
          error: "That nearby device is no longer in range.",
        });
        return;
      }

      const message = {
        id: crypto.randomUUID(),
        scope: "direct" as const,
        fromDeviceId: sender.deviceId,
        fromDeviceCode: sender.deviceCode,
        fromDeviceType: sender.deviceType,
        fromPlatformLabel: sender.platformLabel,
        toDeviceId: targetDevice.deviceId,
        text: safeText,
        timestamp: new Date().toISOString(),
      };

      socket.emit("nearby-devices:chat:message", message);
      io.to(targetDevice.socketId).emit("nearby-devices:chat:message", message);
      ack?.({ ok: true, message });
    }
  );

  socket.on("nearby-devices:leave", () => {
    const leaving = nearbyDevicesBySocket.get(socket.id);
    if (!leaving) return;
    nearbyDevicesBySocket.delete(socket.id);
    nearbyDeviceRateWindow.delete(socket.id);
    detachNearbyDevicePairings(leaving);
    broadcastNearbyDeviceUpdates([leaving]);
  });

  socket.on("disconnect", () => {
    const leavingDevice = nearbyDevicesBySocket.get(socket.id);
    if (leavingDevice) {
      nearbyDevicesBySocket.delete(socket.id);
      nearbyDeviceRateWindow.delete(socket.id);
      detachNearbyDevicePairings(leavingDevice);
      broadcastNearbyDeviceUpdates([leavingDevice]);
    }

    const disconnected = connectedUsers.get(socket.id);
    connectedUsers.delete(socket.id);
    if (!disconnected) return;
    // If the user has no other open tabs/sockets, immediately mark them offline
    let hasOtherSocket = false;
    connectedUsers.forEach((entry) => {
      if (entry.usernameKey === disconnected.usernameKey) {
        hasOtherSocket = true;
      }
    });
    if (!hasOtherSocket) {
      markUserOffline(disconnected.usernameKey).catch((err) => {
        console.error("socket disconnect offline error:", err);
      });
    }
  });
});

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
