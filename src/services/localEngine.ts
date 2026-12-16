import type {
  AppNotification,
  BlockedPeer,
  CampusMediaItem,
  ChatRequestData,
  ChatResponseData,
  DirectMessage,
  DmThreadStatus,
  DmThreadSummary,
  GenderOption,
  LoungeMessage,
  MediaKind,
  NearbyQueryData,
  NearbyUser,
  PublicGender,
  ReelFilter,
  UpdateLocationData,
} from "../types";
import {
  clearOfflineStorageForTests,
  createEmptyOfflineSnapshot,
  flushOfflineStorageWrites,
  loadMergedOfflineSnapshot,
  persistBlocksToIdb,
  persistCampusMediaToIdb,
  persistDirectMessageToIdb,
  persistLoungeMessageToIdb,
  persistNotificationsToIdb,
  persistOwnProfile,
  persistUserProfileToIdb,
  readLocalStorageSnapshot,
  saveMediaBlob,
  writeLocalStorageSnapshot,
  type OfflineDbSnapshot,
  type OfflineMediaRecord,
  type OfflineUserRecord,
  type OwnSavedProfile,
} from "./offlineStorage";

const LOCAL_BUS_NAME = "campusradius_ondevice_bus_v1";
const MAX_LOUNGE_ITEMS = 500;
const MAX_DM_ITEMS = 1000;
const MAX_MEDIA_ITEMS = 150;
const MAX_NOTIFS = 100;

const DEFAULT_DEMO_COORDS = { latitude: 17.385, longitude: 78.4867 };

function toPublicGender(gender?: GenderOption): PublicGender | undefined {
  return gender === "male" || gender === "female" ? gender : undefined;
}

function makeId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const earthRadius = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(earthRadius * c);
}

let cachedDb: OfflineDbSnapshot | null = null;
let hydrationPromise: Promise<OfflineDbSnapshot> | null = null;

function readDb(): OfflineDbSnapshot {
  if (cachedDb) return cachedDb;
  cachedDb = readLocalStorageSnapshot();
  return cachedDb;
}

function writeDb(db: OfflineDbSnapshot): void {
  cachedDb = db;
  writeLocalStorageSnapshot(db);
}

/**
 * Hydrates the in-memory offline engine from IndexedDB + localStorage so full message
 * histories, direct chats, profiles, and photo/reel drops are restored cleanly on startup.
 */
export async function hydrateLocalEngine(): Promise<OfflineDbSnapshot> {
  if (hydrationPromise) return hydrationPromise;
  hydrationPromise = loadMergedOfflineSnapshot().then((merged) => {
    cachedDb = merged;
    writeLocalStorageSnapshot(merged);
    return merged;
  });
  return hydrationPromise;
}

export function getHydratedOwnProfile(): OwnSavedProfile | null {
  return readDb().ownProfile ?? null;
}

export function saveOwnLocalProfile(
  profile: Omit<OwnSavedProfile, "key" | "updatedAt">
): OwnSavedProfile {
  const saved = persistOwnProfile(profile);
  const db = readDb();
  db.ownProfile = saved;
  writeDb(db);
  return saved;
}

export function flushLocalEngineWrites(): Promise<void> {
  return flushOfflineStorageWrites();
}

export interface LocalBusEvent {
  type:
    | "nearby_change"
    | "lounge:message"
    | "dm:message"
    | "notification:new"
    | "media:created"
    | "media:updated"
    | "blocks:updated";
  payload: unknown;
}

function broadcastLocalEvent(event: LocalBusEvent): void {
  if (typeof BroadcastChannel === "undefined") return;
  try {
    const ch = new BroadcastChannel(LOCAL_BUS_NAME);
    ch.postMessage(event);
    ch.close();
  } catch {
    // BroadcastChannel may be unavailable in older WebViews
  }
}

export function subscribeLocalBus(listener: (event: LocalBusEvent) => void): () => void {
  if (typeof BroadcastChannel === "undefined") return () => {};
  try {
    const ch = new BroadcastChannel(LOCAL_BUS_NAME);
    const handler = (ev: MessageEvent<LocalBusEvent>) => {
      if (ev.data && typeof ev.data.type === "string") {
        listener(ev.data);
      }
    };
    ch.addEventListener("message", handler);
    return () => {
      ch.removeEventListener("message", handler);
      ch.close();
    };
  } catch {
    return () => {};
  }
}

function isBlockedBetween(db: OfflineDbSnapshot, keyA: string, keyB: string): boolean {
  const listA = db.blocks[keyA] ?? [];
  const listB = db.blocks[keyB] ?? [];
  return (
    listA.some((entry) => entry.username.toLowerCase() === keyB) ||
    listB.some((entry) => entry.username.toLowerCase() === keyA)
  );
}

function isNearDefaultDemoCoords(lat: number, lng: number): boolean {
  return haversineMeters(lat, lng, DEFAULT_DEMO_COORDS.latitude, DEFAULT_DEMO_COORDS.longitude) <= 600;
}

function buildLocalDemoPeers(now: number): OfflineUserRecord[] {
  return [
    {
      username: "Ananya_CS",
      usernameKey: "ananya_cs",
      fullName: "Ananya Rao",
      bio: "Working on study notes near Central Library.",
      vibe: "Studying",
      activityTags: ["Studying", "Free to talk"],
      dailyStreak: 4,
      gender: "female",
      isAnonymous: false,
      latitude: 17.38535,
      longitude: 78.48705,
      radius: 250,
      isVisible: true,
      lastActive: now,
      isDemoPeer: true,
      course: "B.Tech CSE",
      interests: ["Algorithms", "Coffee", "Design"],
    },
    {
      username: "Compass #412",
      usernameKey: "compass #412",
      bio: "Grabbing coffee near the quad — happy to chat!",
      vibe: "Coffee break",
      activityTags: ["Coffee break"],
      dailyStreak: 2,
      gender: "prefer_not_to_say",
      isAnonymous: true,
      latitude: 17.38472,
      longitude: 78.4864,
      radius: 200,
      isVisible: true,
      lastActive: now,
      isDemoPeer: true,
    },
  ];
}

export function resetLocalEngineForTests(): void {
  cachedDb = createEmptyOfflineSnapshot();
  hydrationPromise = null;
  void clearOfflineStorageForTests();
}

export function localEnsureSessionToken(handle: string): string | undefined {
  const key = handle.trim().toLowerCase();
  if (!key) return undefined;
  return makeId("local_tok");
}

export function localUpdateLocation(
  data: UpdateLocationData
): { success: boolean; sessionToken: string } {
  const cleanUsername = data.username.trim();
  const key = cleanUsername.toLowerCase();
  const db = readDb();

  const record: OfflineUserRecord = {
    username: cleanUsername,
    usernameKey: key,
    bio: (data.bio || "").trim().slice(0, 200),
    vibe: data.vibe,
    activityTags: Array.isArray(data.activityTags) ? data.activityTags.slice(0, 3) : [],
    dailyStreak:
      typeof data.dailyStreak === "number" && Number.isFinite(data.dailyStreak)
        ? Math.max(1, Math.min(3650, Math.floor(data.dailyStreak)))
        : 1,
    gender: data.gender ?? "prefer_not_to_say",
    isAnonymous: Boolean(data.isAnonymous),
    latitude: data.latitude,
    longitude: data.longitude,
    radius: Math.max(10, Math.min(500, Number(data.radius) || 150)),
    isVisible: Boolean(data.isVisible),
    lastActive: Date.now(),
  };

  db.users[key] = record;
  writeDb(db);
  persistUserProfileToIdb(record);

  broadcastLocalEvent({
    type: "nearby_change",
    payload: { type: data.isVisible ? "online" : "offline", username: cleanUsername },
  });

  return { success: true, sessionToken: localEnsureSessionToken(cleanUsername) ?? makeId("local_tok") };
}

export function localMarkPresenceOffline(username: string): void {
  const key = username.trim().toLowerCase();
  if (!key) return;
  const db = readDb();
  if (db.users[key]) {
    db.users[key].isVisible = false;
    writeDb(db);
    persistUserProfileToIdb(db.users[key]);
    broadcastLocalEvent({
      type: "nearby_change",
      payload: { type: "offline", username: db.users[key].username },
    });
  }
}

export function localFetchNearbyUsers(data: NearbyQueryData): NearbyUser[] {
  const db = readDb();
  const meKey = (data.username || "").trim().toLowerCase();
  const myRadius = Math.max(10, Math.min(500, Number(data.radius) || 150));
  const now = Date.now();
  const activeCutoff = now - 5 * 60 * 1000;

  const candidates: OfflineUserRecord[] = Object.values(db.users).filter(
    (u) => u.isVisible && u.lastActive >= activeCutoff
  );

  if (isNearDefaultDemoCoords(data.latitude, data.longitude)) {
    for (const demoPeer of buildLocalDemoPeers(now)) {
      if (!candidates.some((c) => c.usernameKey === demoPeer.usernameKey)) {
        candidates.push(demoPeer);
      }
    }
  }

  return candidates
    .filter((u) => u.usernameKey !== meKey)
    .filter((u) => !meKey || !isBlockedBetween(db, meKey, u.usernameKey))
    .map((u) => {
      const distance = haversineMeters(data.latitude, data.longitude, u.latitude, u.longitude);
      return { record: u, distance };
    })
    .filter(({ record, distance }) => distance <= myRadius && distance <= record.radius)
    .sort((a, b) => a.distance - b.distance)
    .map(({ record, distance }): NearbyUser => ({
      username: record.username,
      bio: record.bio,
      vibe: record.vibe,
      activityTags: record.activityTags,
      dailyStreak: record.dailyStreak,
      gender: toPublicGender(record.gender),
      isAnonymous: record.isAnonymous,
      fullName: record.fullName,
      course: record.course,
      interests: record.interests,
      latitude: record.latitude,
      longitude: record.longitude,
      distance,
    }));
}

export function localFetchBlockedUsers(me: string): BlockedPeer[] {
  const key = me.trim().toLowerCase();
  if (!key) return [];
  const db = readDb();
  return db.blocks[key] ?? [];
}

export function localBlockPeer(
  me: string,
  target: string
): { success: boolean; blocked: BlockedPeer; blockedUsers: BlockedPeer[] } {
  const meKey = me.trim().toLowerCase();
  const cleanTarget = target.trim();
  const targetKey = cleanTarget.toLowerCase();
  const db = readDb();

  const current = db.blocks[meKey] ?? [];
  const existing = current.find((entry) => entry.username.toLowerCase() === targetKey);
  const blocked: BlockedPeer = existing ?? {
    username: cleanTarget,
    blockedAt: new Date().toISOString(),
  };

  if (!existing) {
    db.blocks[meKey] = [blocked, ...current];
    writeDb(db);
    persistBlocksToIdb(meKey, db.blocks[meKey]);
    broadcastLocalEvent({ type: "blocks:updated", payload: { blocked: db.blocks[meKey] } });
  }

  return { success: true, blocked, blockedUsers: db.blocks[meKey] ?? [] };
}

export function localUnblockPeer(
  me: string,
  target: string
): { success: boolean; blockedUsers: BlockedPeer[] } {
  const meKey = me.trim().toLowerCase();
  const targetKey = target.trim().toLowerCase();
  const db = readDb();

  db.blocks[meKey] = (db.blocks[meKey] ?? []).filter(
    (entry) => entry.username.toLowerCase() !== targetKey
  );
  writeDb(db);
  persistBlocksToIdb(meKey, db.blocks[meKey]);
  broadcastLocalEvent({ type: "blocks:updated", payload: { blocked: db.blocks[meKey] } });
  return { success: true, blockedUsers: db.blocks[meKey] };
}

export function localFetchLoungeMessages(params: {
  latitude: number;
  longitude: number;
  radius: number;
  viewer?: string;
}): LoungeMessage[] {
  const db = readDb();
  const viewerKey = (params.viewer || "").trim().toLowerCase();
  const maxRadius = Math.max(10, Math.min(500, Number(params.radius) || 150));

  return db.lounge
    .filter((msg) => !viewerKey || !isBlockedBetween(db, viewerKey, msg.senderAlias.toLowerCase()))
    .map((msg) => ({
      ...msg,
      distance: haversineMeters(params.latitude, params.longitude, msg.latitude, msg.longitude),
    }))
    .filter((msg) => (msg.distance ?? 0) <= maxRadius);
}

export function localPostLoungeMessage(data: {
  senderAlias: string;
  isAnonymous: boolean;
  text: string;
  photoDataUrl?: string;
  latitude: number;
  longitude: number;
}): LoungeMessage {
  const db = readDb();
  const created: LoungeMessage = {
    id: makeId("lounge"),
    senderAlias: data.senderAlias.trim(),
    isAnonymous: Boolean(data.isAnonymous),
    text: data.text.trim().slice(0, 500),
    photoDataUrl: data.photoDataUrl,
    latitude: data.latitude,
    longitude: data.longitude,
    distance: 0,
    timestamp: new Date().toISOString(),
  };
  db.lounge = [...db.lounge, created].slice(-MAX_LOUNGE_ITEMS);
  writeDb(db);
  persistLoungeMessageToIdb(created);
  broadcastLocalEvent({ type: "lounge:message", payload: created });
  return created;
}

export function localFetchDirectMessages(me: string, peer: string): DirectMessage[] {
  const meKey = me.trim().toLowerCase();
  const peerKey = peer.trim().toLowerCase();
  const db = readDb();
  if (isBlockedBetween(db, meKey, peerKey)) return [];
  return db.dms.filter(
    (msg) =>
      (msg.from.toLowerCase() === meKey && msg.to.toLowerCase() === peerKey) ||
      (msg.from.toLowerCase() === peerKey && msg.to.toLowerCase() === meKey)
  );
}

export function localPostDirectMessage(data: {
  from: string;
  to: string;
  isAnonymous: boolean;
  text: string;
  photoDataUrl?: string;
}): DirectMessage {
  const from = data.from.trim();
  const to = data.to.trim();
  const fromKey = from.toLowerCase();
  const toKey = to.toLowerCase();
  const db = readDb();

  if (isBlockedBetween(db, fromKey, toKey)) {
    throw new Error("Cannot message a blocked user.");
  }

  const threadMsgs = db.dms.filter(
    (msg) =>
      (msg.from.toLowerCase() === fromKey && msg.to.toLowerCase() === toKey) ||
      (msg.from.toLowerCase() === toKey && msg.to.toLowerCase() === fromKey)
  );

  const sentByMe = threadMsgs.filter((m) => m.from.toLowerCase() === fromKey);
  const sentByPeer = threadMsgs.filter((m) => m.from.toLowerCase() === toKey);
  if (sentByMe.length >= 1 && sentByPeer.length === 0) {
    throw new Error("Wait for their reply before sending another message.");
  }

  const nowIso = new Date().toISOString();
  const kind: DirectMessage["kind"] =
    threadMsgs.length === 0 ? "opener" : sentByMe.length === 0 ? "reply" : "message";
  const threadStatus: DmThreadStatus =
    sentByPeer.length > 0 ? "unlocked" : "pending_reply";

  const created: DirectMessage = {
    id: makeId("dm"),
    from,
    to,
    isAnonymous: Boolean(data.isAnonymous),
    fromGender: toPublicGender(db.users[fromKey]?.gender),
    peerGender: toPublicGender(db.users[toKey]?.gender),
    kind,
    threadStatus,
    text: data.text.trim().slice(0, 1000),
    photoDataUrl: data.photoDataUrl,
    timestamp: nowIso,
  };

  db.dms = [...db.dms, created].slice(-MAX_DM_ITEMS);
  persistDirectMessageToIdb(created);

  if (kind === "opener" || kind === "reply") {
    const notif: AppNotification = {
      id: makeId("notif"),
      recipient: to,
      from,
      fromGender: toPublicGender(db.users[fromKey]?.gender),
      isAnonymous: Boolean(data.isAnonymous),
      type: kind,
      messageId: created.id,
      preview: created.text || "Sent a photo",
      read: false,
      timestamp: nowIso,
    };
    db.notifications[toKey] = [notif, ...(db.notifications[toKey] ?? [])].slice(0, MAX_NOTIFS);
    persistNotificationsToIdb(toKey, db.notifications[toKey]);
    broadcastLocalEvent({ type: "notification:new", payload: notif });
  }

  writeDb(db);
  broadcastLocalEvent({ type: "dm:message", payload: created });
  return created;
}

export function localFetchDmThreads(me: string): DmThreadSummary[] {
  const meKey = me.trim().toLowerCase();
  const db = readDb();
  const byPeer = new Map<string, { peerName: string; messages: DirectMessage[] }>();

  for (const msg of db.dms) {
    const fromKey = msg.from.toLowerCase();
    const toKey = msg.to.toLowerCase();
    if (fromKey !== meKey && toKey !== meKey) continue;
    const peerKey = fromKey === meKey ? toKey : fromKey;
    const peerName = fromKey === meKey ? msg.to : msg.from;
    if (isBlockedBetween(db, meKey, peerKey)) continue;
    const existing = byPeer.get(peerKey) ?? { peerName, messages: [] };
    existing.messages.push(msg);
    byPeer.set(peerKey, existing);
  }

  const threads: DmThreadSummary[] = [];

  for (const [peerKey, entry] of byPeer.entries()) {
    const msgs = entry.messages;
    const first = msgs[0];
    const last = msgs[msgs.length - 1];
    const sentByMe = msgs.filter((m) => m.from.toLowerCase() === meKey).length;
    const sentByPeer = msgs.filter((m) => m.from.toLowerCase() === peerKey).length;
    const status: DmThreadStatus =
      sentByMe > 0 && sentByPeer > 0
        ? "unlocked"
        : msgs.length > 0
          ? "pending_reply"
          : "none";
    const openerBy = first ? first.from : null;
    const isIncomingOpener = status === "pending_reply" && first?.from.toLowerCase() === peerKey;
    const canSend = status === "unlocked" || sentByMe === 0;

    threads.push({
      peer: entry.peerName,
      peerGender: toPublicGender(db.users[peerKey]?.gender),
      status,
      openerBy,
      isIncomingOpener,
      canSend,
      lastMessage: last.text || "Photo",
      lastTimestamp: last.timestamp,
      messageCount: msgs.length,
    });
  }

  return threads.sort((a, b) => b.lastTimestamp.localeCompare(a.lastTimestamp));
}

export function localFetchNotifications(
  me: string
): { notifications: AppNotification[]; unreadCount: number } {
  const meKey = me.trim().toLowerCase();
  const db = readDb();
  const notifications = (db.notifications[meKey] ?? []).filter(
    (n) => !isBlockedBetween(db, meKey, n.from.toLowerCase())
  );
  const unreadCount = notifications.filter((n) => !n.read).length;
  return { notifications, unreadCount };
}

export function localMarkNotificationsRead(
  me: string,
  notificationId?: string
): { success: boolean; unreadCount: number } {
  const meKey = me.trim().toLowerCase();
  const db = readDb();
  db.notifications[meKey] = (db.notifications[meKey] ?? []).map((n) =>
    !notificationId || n.id === notificationId ? { ...n, read: true } : n
  );
  writeDb(db);
  persistNotificationsToIdb(meKey, db.notifications[meKey]);
  const unreadCount = db.notifications[meKey].filter((n) => !n.read).length;
  return { success: true, unreadCount };
}

export function localFetchCampusMedia(params: {
  kind?: MediaKind;
  latitude: number;
  longitude: number;
  radius?: number;
  viewer?: string;
}): CampusMediaItem[] {
  const db = readDb();
  const viewerKey = (params.viewer || "").trim().toLowerCase();
  const maxRadius = params.radius ?? 5000;

  return db.media
    .filter((item) => !params.kind || item.kind === params.kind)
    .filter((item) => !viewerKey || !isBlockedBetween(db, viewerKey, item.author.toLowerCase()))
    .map((item) => {
      const distance = haversineMeters(
        params.latitude,
        params.longitude,
        item.latitude,
        item.longitude
      );
      const { likedBy, ...rest } = item;
      return {
        ...rest,
        distance,
        likedByMe: viewerKey ? likedBy.includes(viewerKey) : false,
      };
    })
    .filter((item) => (item.distance ?? 0) <= maxRadius);
}

export function localUploadCampusMedia(data: {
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
}): CampusMediaItem {
  const db = readDb();
  const created: OfflineMediaRecord = {
    id: makeId("media"),
    kind: data.kind,
    author: data.author.trim(),
    isAnonymous: Boolean(data.isAnonymous),
    caption: data.caption.trim().slice(0, 300),
    spotLabel: data.spotLabel.trim().slice(0, 80) || "Campus Spot",
    mediaUrl: data.mediaUrl,
    mediaMime: data.mediaMime,
    slideUrls: data.slideUrls,
    reelFilter: data.reelFilter,
    soundMood: data.soundMood,
    latitude: data.latitude,
    longitude: data.longitude,
    distance: 0,
    likes: 0,
    likedByMe: false,
    comments: [],
    createdAt: new Date().toISOString(),
    likedBy: [],
  };

  db.media = [created, ...db.media].slice(0, MAX_MEDIA_ITEMS);
  writeDb(db);
  persistCampusMediaToIdb(created);
  const { likedBy: _likedBy, ...publicItem } = created;
  broadcastLocalEvent({ type: "media:created", payload: publicItem });
  return publicItem;
}

export interface LocalMediaImportPayload {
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
  createdAt?: string;
  primaryBlob?: Blob;
  slideBlobs?: Blob[];
}

/**
 * Imports a photo or video received via P2P WebRTC or `.crdrop` package directly into
 * on-device IndexedDB binary storage (`media_blobs`) + `campus_media` feed without any server.
 */
export async function localImportCampusMedia(
  payload: LocalMediaImportPayload,
  viewerCoords?: { latitude: number; longitude: number } | null
): Promise<CampusMediaItem> {
  await hydrateLocalEngine();
  const db = readDb();

  let mediaUrl: string | undefined;
  let mediaMime = payload.mediaMime;
  if (payload.primaryBlob && payload.primaryBlob.size > 0) {
    mediaUrl = await saveMediaBlob(payload.primaryBlob);
    mediaMime = mediaMime || payload.primaryBlob.type || undefined;
  }

  let slideUrls: string[] | undefined;
  if (Array.isArray(payload.slideBlobs) && payload.slideBlobs.length > 0) {
    slideUrls = await Promise.all(payload.slideBlobs.map((blob) => saveMediaBlob(blob)));
    mediaMime = mediaMime || payload.slideBlobs[0]?.type || "image/jpeg";
  }

  // Keep original coordinates when nearby; pin to viewer's campus area if transferred from far away
  let latitude = payload.latitude;
  let longitude = payload.longitude;
  if (viewerCoords) {
    const dist = haversineMeters(viewerCoords.latitude, viewerCoords.longitude, latitude, longitude);
    if (dist > 4500) {
      latitude = viewerCoords.latitude;
      longitude = viewerCoords.longitude;
    }
  }

  const dedupId = payload.originalId?.trim();
  const existingIdx = dedupId ? db.media.findIndex((item) => item.id === dedupId) : -1;

  const created: OfflineMediaRecord = {
    id: dedupId || makeId("drop"),
    kind: payload.kind,
    author: payload.author.trim().slice(0, 60) || "Nearby Student",
    isAnonymous: Boolean(payload.isAnonymous),
    caption: (payload.caption || "").trim().slice(0, 300),
    spotLabel: (payload.spotLabel || "Campus Spot").trim().slice(0, 80) || "Campus Spot",
    mediaUrl,
    mediaMime,
    slideUrls,
    visualPreset: payload.visualPreset,
    reelFilter: payload.reelFilter,
    soundMood: payload.soundMood,
    latitude,
    longitude,
    distance: viewerCoords
      ? haversineMeters(viewerCoords.latitude, viewerCoords.longitude, latitude, longitude)
      : 0,
    likes: existingIdx >= 0 ? db.media[existingIdx].likes : 0,
    likedByMe: false,
    comments: existingIdx >= 0 ? db.media[existingIdx].comments : [],
    createdAt: payload.createdAt || new Date().toISOString(),
    likedBy: existingIdx >= 0 ? db.media[existingIdx].likedBy : [],
  };

  if (existingIdx >= 0) {
    db.media = [created, ...db.media.filter((item) => item.id !== created.id)].slice(
      0,
      MAX_MEDIA_ITEMS
    );
  } else {
    db.media = [created, ...db.media].slice(0, MAX_MEDIA_ITEMS);
  }

  writeDb(db);
  persistCampusMediaToIdb(created);
  const { likedBy: _likedBy, ...publicItem } = created;
  broadcastLocalEvent({ type: "media:created", payload: publicItem });
  return publicItem;
}

export function localToggleMediaLike(mediaId: string, viewer: string): CampusMediaItem {
  const db = readDb();
  const viewerKey = viewer.trim().toLowerCase();
  const target = db.media.find((item) => item.id === mediaId);
  if (!target) {
    throw new Error("Media drop not found.");
  }

  const alreadyLiked = target.likedBy.includes(viewerKey);
  target.likedBy = alreadyLiked
    ? target.likedBy.filter((k) => k !== viewerKey)
    : [...target.likedBy, viewerKey];
  target.likes = target.likedBy.length;
  writeDb(db);
  persistCampusMediaToIdb(target);

  const { likedBy: _likedBy, ...publicItem } = target;
  const response: CampusMediaItem = { ...publicItem, likedByMe: !alreadyLiked };
  broadcastLocalEvent({
    type: "media:updated",
    payload: { id: target.id, likes: target.likes, comments: target.comments },
  });
  return response;
}

export function localAddMediaComment(
  mediaId: string,
  data: { author: string; isAnonymous: boolean; text: string }
): CampusMediaItem {
  const db = readDb();
  const target = db.media.find((item) => item.id === mediaId);
  if (!target) {
    throw new Error("Media drop not found.");
  }

  target.comments = [
    ...target.comments,
    {
      id: makeId("cmt"),
      author: data.author.trim(),
      isAnonymous: Boolean(data.isAnonymous),
      text: data.text.trim().slice(0, 300),
      timestamp: new Date().toISOString(),
    },
  ];
  writeDb(db);
  persistCampusMediaToIdb(target);

  const { likedBy: _likedBy, ...publicItem } = target;
  broadcastLocalEvent({
    type: "media:updated",
    payload: { id: target.id, likes: target.likes, comments: target.comments },
  });
  return publicItem;
}

export function localSendChatMessage(data: ChatRequestData): ChatResponseData {
  const count = Array.isArray(data.nearbyUsers) ? data.nearbyUsers.length : 0;
  const q = data.message.toLowerCase();

  if (q.includes("privacy") || q.includes("server") || q.includes("local") || q.includes("key")) {
    return {
      reply:
        "CampusRadius runs 100% locally with zero API keys and no external server—your profile, messages, direct chats, and media drops stay saved in your device's IndexedDB and localStorage.",
    };
  }

  if (q.includes("nearby") || q.includes("who")) {
    if (count === 0) {
      return {
        reply:
          "No nearby profiles are currently inside your radius. Try Demo Campus or adjust your radius slider to explore nearby locations.",
      };
    }
    const summary = (data.nearbyUsers ?? [])
      .slice(0, 4)
      .map((u) => `${u.username} (${u.distance}m)`)
      .join(", ");
    return {
      reply: `There ${count === 1 ? "is" : "are"} ${count} nearby profile${count === 1 ? "" : "s"} in your radius: ${summary}.`,
    };
  }

  return {
    reply: `Local offline storage (IndexedDB + localStorage) is active with zero API keys (${count} nearby profile${count === 1 ? "" : "s"} in view).`,
  };
}
