export type ActivityMoodTag =
  | "Free to talk"
  | "Studying"
  | "Looking for lunch"
  | "Coffee break"
  | "Chilling"
  | "Gym / Walk"
  | "Exploring"
  | "Jamming";

export type VibeOption =
  | ActivityMoodTag
  | "Open to chat"
  | "";

export type GenderOption = "male" | "female" | "prefer_not_to_say";
export type PublicGender = "male" | "female";

export interface DailyStreakState {
  currentStreak: number;
  longestStreak: number;
  lastActiveDate: string;
}

export interface NearbyUser {
  username: string;
  bio: string;
  distance: number;
  isAnonymous?: boolean;
  vibe?: string;
  activityTags?: string[];
  dailyStreak?: number;
  gender?: PublicGender;
  fullName?: string;
  instagram?: string;
  facebook?: string;
  course?: string;
  interests?: string[];
  latitude?: number;
  longitude?: number;
}

export interface FavoriteUser {
  username: string;
  bio: string;
  isAnonymous?: boolean;
  vibe?: string;
  activityTags?: string[];
  dailyStreak?: number;
  fullName?: string;
  instagram?: string;
  facebook?: string;
  course?: string;
  interests?: string[];
  savedAt: number;
}

export interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface UpdateLocationData {
  username: string;
  bio: string;
  latitude: number;
  longitude: number;
  radius: number;
  isVisible: boolean;
  isAnonymous?: boolean;
  vibe?: string;
  activityTags?: string[];
  dailyStreak?: number;
  gender?: GenderOption;
}

export interface NearbyQueryData {
  username?: string;
  latitude: number;
  longitude: number;
  radius: number;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface ChatRequestData {
  message: string;
  username?: string;
  bio?: string;
  nearbyUsers?: NearbyUser[];
}

export interface ChatResponseData {
  reply: string;
}

export interface LoungeMessage {
  id: string;
  senderAlias: string;
  isAnonymous: boolean;
  text: string;
  photoDataUrl?: string;
  latitude: number;
  longitude: number;
  distance?: number;
  timestamp: string;
}

export type DirectMessageKind = "opener" | "reply" | "message";
export type DmThreadStatus = "none" | "pending_reply" | "unlocked";

export interface DirectMessage {
  id: string;
  from: string;
  to: string;
  isAnonymous: boolean;
  fromGender?: PublicGender;
  peerGender?: PublicGender;
  kind?: DirectMessageKind;
  threadStatus?: DmThreadStatus;
  text: string;
  photoDataUrl?: string;
  timestamp: string;
}

export interface DmThreadSummary {
  peer: string;
  peerGender?: PublicGender;
  status: DmThreadStatus;
  openerBy: string | null;
  isIncomingOpener: boolean;
  canSend: boolean;
  lastMessage: string;
  lastTimestamp: string;
  messageCount: number;
}

export interface AppNotification {
  id: string;
  recipient: string;
  from: string;
  fromGender?: PublicGender;
  isAnonymous: boolean;
  type: "opener" | "reply";
  messageId: string;
  preview: string;
  read: boolean;
  timestamp: string;
}

export type MediaKind = "photo" | "reel";
export type ReelFilter = "natural" | "golden" | "film" | "noir";

export interface MediaComment {
  id: string;
  author: string;
  isAnonymous: boolean;
  text: string;
  timestamp: string;
}

export interface CampusMediaItem {
  id: string;
  kind: MediaKind;
  author: string;
  isAnonymous: boolean;
  caption: string;
  spotLabel: string;
  mediaUrl?: string;
  mediaMime?: string;
  slideUrls?: string[];
  visualPreset?: "library" | "quad" | "amphitheatre" | "hackathon" | "walkway";
  reelFilter?: ReelFilter;
  soundMood?: string;
  latitude: number;
  longitude: number;
  distance?: number;
  likes: number;
  likedByMe?: boolean;
  comments: MediaComment[];
  createdAt: string;
}

export interface BlockedPeer {
  username: string;
  blockedAt: string;
}
