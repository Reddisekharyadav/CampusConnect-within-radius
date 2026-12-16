import type {
  AppNotification,
  BlockedPeer,
  CampusMediaItem,
  DirectMessage,
  GenderOption,
  LoungeMessage,
} from "../types";

export const OFFLINE_IDB_NAME = "campusradius_offline_db_v1";
export const OFFLINE_IDB_VERSION = 2;
export const OFFLINE_LOCAL_SNAPSHOT_KEY = "campusradius_ondevice_db_v1";
export const OWN_PROFILE_STORAGE_KEY = "campusradius_web_profile";
export const IDB_BLOB_PREFIX = "idb-blob://";

export interface OfflineMediaBlobRecord {
  id: string;
  blob: Blob;
  mime: string;
  size: number;
  createdAt: number;
}

export interface OfflineUserRecord {
  username: string;
  usernameKey: string;
  bio: string;
  vibe?: string;
  activityTags?: string[];
  dailyStreak?: number;
  gender?: GenderOption;
  isAnonymous: boolean;
  latitude: number;
  longitude: number;
  radius: number;
  isVisible: boolean;
  lastActive: number;
  isDemoPeer?: boolean;
  fullName?: string;
  course?: string;
  interests?: string[];
}

export type OfflineMediaRecord = CampusMediaItem & { likedBy: string[] };

export interface OwnSavedProfile {
  key: "self";
  username: string;
  bio: string;
  activityTags?: string[];
  gender?: GenderOption;
  radius?: number;
  isAnonymous?: boolean;
  updatedAt: number;
}

export interface OfflineDbSnapshot {
  users: Record<string, OfflineUserRecord>;
  blocks: Record<string, BlockedPeer[]>;
  lounge: LoungeMessage[];
  dms: DirectMessage[];
  notifications: Record<string, AppNotification[]>;
  media: OfflineMediaRecord[];
  ownProfile?: OwnSavedProfile | null;
}

const STORES = {
  profiles: "profiles",
  blocks: "blocks",
  lounge: "lounge_messages",
  dms: "direct_messages",
  notifications: "notifications",
  media: "campus_media",
  appProfile: "app_profile",
  mediaBlobs: "media_blobs",
} as const;

// In-memory binary blob + object URL cache so videos/photos render without re-reading IDB on every frame
const memoryBlobCache = new Map<string, Blob>();
const objectUrlCache = new Map<string, string>();

export function createEmptyOfflineSnapshot(): OfflineDbSnapshot {
  return {
    users: {},
    blocks: {},
    lounge: [],
    dms: [],
    notifications: {},
    media: [],
    ownProfile: null,
  };
}

function getIdbFactory(): IDBFactory | null {
  if (typeof globalThis === "undefined") return null;
  const idb = (globalThis as unknown as { indexedDB?: IDBFactory }).indexedDB;
  return idb && typeof idb.open === "function" ? idb : null;
}

let cachedDbPromise: Promise<IDBDatabase | null> | null = null;
let pendingWriteChain: Promise<void> = Promise.resolve();

export function openOfflineIdb(): Promise<IDBDatabase | null> {
  const idb = getIdbFactory();
  if (!idb) return Promise.resolve(null);
  if (cachedDbPromise) return cachedDbPromise;

  cachedDbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = idb.open(OFFLINE_IDB_NAME, OFFLINE_IDB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORES.profiles)) {
          db.createObjectStore(STORES.profiles, { keyPath: "usernameKey" });
        }
        if (!db.objectStoreNames.contains(STORES.blocks)) {
          db.createObjectStore(STORES.blocks, { keyPath: "ownerKey" });
        }
        if (!db.objectStoreNames.contains(STORES.lounge)) {
          db.createObjectStore(STORES.lounge, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(STORES.dms)) {
          db.createObjectStore(STORES.dms, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(STORES.notifications)) {
          db.createObjectStore(STORES.notifications, { keyPath: "recipientKey" });
        }
        if (!db.objectStoreNames.contains(STORES.media)) {
          db.createObjectStore(STORES.media, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(STORES.appProfile)) {
          db.createObjectStore(STORES.appProfile, { keyPath: "key" });
        }
        if (!db.objectStoreNames.contains(STORES.mediaBlobs)) {
          db.createObjectStore(STORES.mediaBlobs, { keyPath: "id" });
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          cachedDbPromise = null;
        };
        resolve(db);
      };

      request.onerror = () => {
        cachedDbPromise = null;
        resolve(null);
      };

      request.onblocked = () => {
        resolve(null);
      };
    } catch {
      cachedDbPromise = null;
      resolve(null);
    }
  });

  return cachedDbPromise;
}

function readAllFromStore<T>(db: IDBDatabase, storeName: string): Promise<T[]> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, "readonly");
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as T[]) : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

function putRecordInStore(db: IDBDatabase, storeName: string, record: unknown): Promise<void> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

function enqueueIdbWrite(task: (db: IDBDatabase) => Promise<void>): void {
  pendingWriteChain = pendingWriteChain
    .then(async () => {
      const db = await openOfflineIdb();
      if (!db) return;
      await task(db);
    })
    .catch(() => {
      // Never break runtime flow on storage error
    });
}

export function flushOfflineStorageWrites(): Promise<void> {
  return pendingWriteChain;
}

export function readLocalStorageSnapshot(): OfflineDbSnapshot {
  const empty = createEmptyOfflineSnapshot();
  if (typeof window === "undefined") return empty;
  try {
    const raw = window.localStorage.getItem(OFFLINE_LOCAL_SNAPSHOT_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<OfflineDbSnapshot>;
    return {
      users: parsed.users && typeof parsed.users === "object" ? parsed.users : {},
      blocks: parsed.blocks && typeof parsed.blocks === "object" ? parsed.blocks : {},
      lounge: Array.isArray(parsed.lounge) ? parsed.lounge : [],
      dms: Array.isArray(parsed.dms) ? parsed.dms : [],
      notifications:
        parsed.notifications && typeof parsed.notifications === "object"
          ? parsed.notifications
          : {},
      media: Array.isArray(parsed.media) ? parsed.media : [],
      ownProfile: parsed.ownProfile ?? null,
    };
  } catch {
    return empty;
  }
}

/**
 * Strips oversized inline base64 data URLs only from the synchronous localStorage fallback mirror
 * when quota is tight; IndexedDB always retains full-fidelity media payloads.
 */
function buildQuotaSafeSnapshot(snapshot: OfflineDbSnapshot): OfflineDbSnapshot {
  return {
    users: snapshot.users,
    blocks: snapshot.blocks,
    lounge: snapshot.lounge.slice(-80).map((m) =>
      m.photoDataUrl && m.photoDataUrl.length > 60_000 ? { ...m, photoDataUrl: undefined } : m
    ),
    dms: snapshot.dms.slice(-150).map((m) =>
      m.photoDataUrl && m.photoDataUrl.length > 60_000 ? { ...m, photoDataUrl: undefined } : m
    ),
    notifications: snapshot.notifications,
    media: snapshot.media.slice(0, 20).map((item) => ({
      ...item,
      mediaUrl:
        item.mediaUrl && item.mediaUrl.length > 60_000 ? undefined : item.mediaUrl,
      slideUrls: item.slideUrls?.filter((u) => u.length <= 60_000),
    })),
    ownProfile: snapshot.ownProfile ?? null,
  };
}

export function writeLocalStorageSnapshot(snapshot: OfflineDbSnapshot): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(OFFLINE_LOCAL_SNAPSHOT_KEY, JSON.stringify(snapshot));
  } catch {
    try {
      window.localStorage.setItem(
        OFFLINE_LOCAL_SNAPSHOT_KEY,
        JSON.stringify(buildQuotaSafeSnapshot(snapshot))
      );
    } catch {
      // Keep IndexedDB + in-memory store active even if localStorage is completely full
    }
  }
}

export function persistUserProfileToIdb(record: OfflineUserRecord): void {
  enqueueIdbWrite((db) => putRecordInStore(db, STORES.profiles, record));
}

export function persistBlocksToIdb(ownerKey: string, list: BlockedPeer[]): void {
  enqueueIdbWrite((db) => putRecordInStore(db, STORES.blocks, { ownerKey, list }));
}

export function persistLoungeMessageToIdb(message: LoungeMessage): void {
  enqueueIdbWrite((db) => putRecordInStore(db, STORES.lounge, message));
}

export function persistDirectMessageToIdb(message: DirectMessage): void {
  enqueueIdbWrite((db) => putRecordInStore(db, STORES.dms, message));
}

export function persistNotificationsToIdb(recipientKey: string, list: AppNotification[]): void {
  enqueueIdbWrite((db) => putRecordInStore(db, STORES.notifications, { recipientKey, list }));
}

export function persistCampusMediaToIdb(media: OfflineMediaRecord): void {
  enqueueIdbWrite((db) => putRecordInStore(db, STORES.media, media));
}

export function persistOwnProfile(profile: Omit<OwnSavedProfile, "key" | "updatedAt">): OwnSavedProfile {
  const full: OwnSavedProfile = {
    key: "self",
    ...profile,
    updatedAt: Date.now(),
  };

  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        OWN_PROFILE_STORAGE_KEY,
        JSON.stringify({
          username: full.username,
          bio: full.bio,
          activityTags: full.activityTags,
          gender: full.gender,
          radius: full.radius,
          isAnonymous: full.isAnonymous,
        })
      );
    } catch {
      // Ignore storage failures
    }
  }

  enqueueIdbWrite((db) => putRecordInStore(db, STORES.appProfile, full));
  return full;
}

function mergeById<T extends { id: string }>(
  primary: T[],
  secondary: T[],
  sortBy: (item: T) => string
): T[] {
  const map = new Map<string, T>();
  for (const item of secondary) {
    if (item?.id) map.set(item.id, item);
  }
  for (const item of primary) {
    if (item?.id) map.set(item.id, item);
  }
  return Array.from(map.values()).sort((a, b) => sortBy(a).localeCompare(sortBy(b)));
}

/**
 * Loads full persisted data from IndexedDB and merges it with any localStorage snapshot
 * so all campus messages, direct chats, media drops, blocks, notifications, and profiles
 * survive page reloads, offline sessions, and mobile app restarts.
 */
export async function loadMergedOfflineSnapshot(): Promise<OfflineDbSnapshot> {
  const localSnap = readLocalStorageSnapshot();
  const db = await openOfflineIdb();
  if (!db) {
    return localSnap;
  }

  const [profiles, blockRows, loungeRows, dmRows, notifRows, mediaRows, appProfileRows] =
    await Promise.all([
      readAllFromStore<OfflineUserRecord>(db, STORES.profiles),
      readAllFromStore<{ ownerKey: string; list: BlockedPeer[] }>(db, STORES.blocks),
      readAllFromStore<LoungeMessage>(db, STORES.lounge),
      readAllFromStore<DirectMessage>(db, STORES.dms),
      readAllFromStore<{ recipientKey: string; list: AppNotification[] }>(db, STORES.notifications),
      readAllFromStore<OfflineMediaRecord>(db, STORES.media),
      readAllFromStore<OwnSavedProfile>(db, STORES.appProfile),
    ]);

  const mergedUsers: Record<string, OfflineUserRecord> = { ...localSnap.users };
  for (const user of profiles) {
    if (!user?.usernameKey) continue;
    const existing = mergedUsers[user.usernameKey];
    if (!existing || user.lastActive >= existing.lastActive) {
      mergedUsers[user.usernameKey] = user;
    }
  }

  const mergedBlocks: Record<string, BlockedPeer[]> = { ...localSnap.blocks };
  for (const row of blockRows) {
    if (row?.ownerKey && Array.isArray(row.list)) {
      mergedBlocks[row.ownerKey] = row.list;
    }
  }

  const mergedNotifs: Record<string, AppNotification[]> = { ...localSnap.notifications };
  for (const row of notifRows) {
    if (row?.recipientKey && Array.isArray(row.list)) {
      mergedNotifs[row.recipientKey] = row.list;
    }
  }

  const mergedLounge = mergeById(loungeRows, localSnap.lounge, (m) => m.timestamp || "");
  const mergedDms = mergeById(dmRows, localSnap.dms, (m) => m.timestamp || "");
  const mergedMedia = mergeById(mediaRows, localSnap.media, (m) => m.createdAt || "").reverse();
  const ownProfile = appProfileRows.find((row) => row?.key === "self") ?? localSnap.ownProfile ?? null;

  return {
    users: mergedUsers,
    blocks: mergedBlocks,
    lounge: mergedLounge,
    dms: mergedDms,
    notifications: mergedNotifs,
    media: mergedMedia,
    ownProfile,
  };
}

export function isIdbBlobRef(url?: string): boolean {
  return typeof url === "string" && url.startsWith(IDB_BLOB_PREFIX);
}

export function extractBlobId(refOrId: string): string {
  return refOrId.startsWith(IDB_BLOB_PREFIX)
    ? refOrId.slice(IDB_BLOB_PREFIX.length)
    : refOrId;
}

function makeBlobId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `blob_${crypto.randomUUID().replace(/-/g, "").slice(0, 14)}`;
  }
  return `blob_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function dataUrlToBlob(dataUrl: string): Blob | null {
  if (!dataUrl.startsWith("data:")) return null;
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx === -1) return null;
  const header = dataUrl.slice(5, commaIdx);
  const body = dataUrl.slice(commaIdx + 1);
  const mime = header.split(";")[0] || "application/octet-stream";
  const isBase64 = header.includes(";base64");
  try {
    if (isBase64) {
      const binary = atob(body);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      return new Blob([bytes], { type: mime });
    }
    return new Blob([decodeURIComponent(body)], { type: mime });
  } catch {
    return null;
  }
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to encode media blob"));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(blob);
  });
}

function getRecordById<T>(db: IDBDatabase, storeName: string, id: string): Promise<T | null> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).get(id);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Stores a raw binary image or video Blob in IndexedDB (`media_blobs`) without Base64 bloat,
 * returning a lightweight `idb-blob://<id>` reference that resolves to an Object URL on demand.
 */
export async function saveMediaBlob(blob: Blob, preferredId?: string): Promise<string> {
  const id = preferredId ? extractBlobId(preferredId) : makeBlobId();
  const record: OfflineMediaBlobRecord = {
    id,
    blob,
    mime: blob.type || "application/octet-stream",
    size: blob.size,
    createdAt: Date.now(),
  };

  memoryBlobCache.set(id, blob);
  if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
    const existingUrl = objectUrlCache.get(id);
    if (existingUrl && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(existingUrl);
    }
    objectUrlCache.set(id, URL.createObjectURL(blob));
  }

  const db = await openOfflineIdb();
  if (db) {
    await putRecordInStore(db, STORES.mediaBlobs, record);
  }

  return `${IDB_BLOB_PREFIX}${id}`;
}

export async function getMediaBlob(refOrId: string): Promise<Blob | null> {
  if (!refOrId) return null;
  const id = extractBlobId(refOrId);
  const cached = memoryBlobCache.get(id);
  if (cached) return cached;

  const db = await openOfflineIdb();
  if (!db) return null;
  const record = await getRecordById<OfflineMediaBlobRecord>(db, STORES.mediaBlobs, id);
  if (record?.blob) {
    memoryBlobCache.set(id, record.blob);
    return record.blob;
  }
  return null;
}

/**
 * Resolves any `idb-blob://` reference into a playable browser `blob:` URL.
 * Non-blob URLs (`data:`, `https:`, relative `/uploads/...`) are returned untouched.
 */
export async function resolveMediaObjectUrl(mediaUrl?: string): Promise<string | undefined> {
  if (!mediaUrl) return undefined;
  if (!isIdbBlobRef(mediaUrl)) return mediaUrl;

  const id = extractBlobId(mediaUrl);
  const cachedUrl = objectUrlCache.get(id);
  if (cachedUrl) return cachedUrl;

  const blob = await getMediaBlob(id);
  if (!blob) return undefined;

  if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
    const created = URL.createObjectURL(blob);
    objectUrlCache.set(id, created);
    return created;
  }
  return blobToDataUrl(blob);
}

/**
 * Converts any stored media URL (`idb-blob://`, `data:`, `blob:`, or same-origin URL)
 * into a raw binary Blob for offline P2P transfer or `.crdrop` export.
 */
export async function resolveAnyMediaToBlob(mediaUrl?: string): Promise<Blob | null> {
  if (!mediaUrl) return null;
  if (isIdbBlobRef(mediaUrl)) {
    return getMediaBlob(mediaUrl);
  }
  if (mediaUrl.startsWith("data:")) {
    return dataUrlToBlob(mediaUrl);
  }
  if (typeof fetch === "function") {
    try {
      const response = await fetch(mediaUrl);
      if (!response.ok) return null;
      return await response.blob();
    } catch {
      return null;
    }
  }
  return null;
}

export async function clearOfflineStorageForTests(): Promise<void> {
  await flushOfflineStorageWrites();
  if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
    for (const url of objectUrlCache.values()) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore
      }
    }
  }
  objectUrlCache.clear();
  memoryBlobCache.clear();

  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(OFFLINE_LOCAL_SNAPSHOT_KEY);
      window.localStorage.removeItem(OWN_PROFILE_STORAGE_KEY);
    } catch {
      // Ignore
    }
  }

  const db = await openOfflineIdb();
  if (db) {
    const storeNames = Object.values(STORES).filter((name) =>
      db.objectStoreNames.contains(name)
    );
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(storeNames, "readwrite");
        for (const name of storeNames) {
          tx.objectStore(name).clear();
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  }
}
