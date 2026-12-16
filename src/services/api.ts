import axios from "axios";
import type {
  AppNotification,
  BlockedPeer,
  CampusMediaItem,
  ChatRequestData,
  ChatResponseData,
  DirectMessage,
  DmThreadSummary,
  LoungeMessage,
  MediaKind,
  NearbyQueryData,
  NearbyUser,
  ReelFilter,
  UpdateLocationData,
} from "../types";

import { isLocalOnlyMode, resolveApiBaseUrl } from "../utils/apiConfig";
import {
  hydrateLocalEngine,
  localAddMediaComment,
  localBlockPeer,
  localEnsureSessionToken,
  localFetchBlockedUsers,
  localFetchCampusMedia,
  localFetchDirectMessages,
  localFetchDmThreads,
  localFetchLoungeMessages,
  localFetchNearbyUsers,
  localFetchNotifications,
  localMarkNotificationsRead,
  localMarkPresenceOffline,
  localPostDirectMessage,
  localPostLoungeMessage,
  localSendChatMessage,
  localToggleMediaLike,
  localUnblockPeer,
  localUpdateLocation,
  localUploadCampusMedia,
} from "./localEngine";

function getApiBaseUrl(): string {
  return resolveApiBaseUrl();
}

function shouldUseLocalEngine(): boolean {
  if (isLocalOnlyMode()) return true;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  return false;
}

function isNetworkUnreachableError(err: unknown): boolean {
  if (!axios.isAxiosError(err)) return false;
  return !err.response;
}

async function withLocalFallback<T>(remoteCall: () => Promise<T>, localCall: () => T): Promise<T> {
  if (shouldUseLocalEngine()) {
    await hydrateLocalEngine();
    return localCall();
  }
  try {
    return await remoteCall();
  } catch (err) {
    if (isNetworkUnreachableError(err)) {
      await hydrateLocalEngine();
      return localCall();
    }
    throw err;
  }
}

const API = axios.create({
  timeout: 25000,
  headers: {
    "Content-Type": "application/json",
  },
});

// In-memory session tokens (never persisted in localStorage/sessionStorage)
const sessionTokensByHandle = new Map<string, string>();

export const getSessionToken = (handle: string): string | undefined =>
  sessionTokensByHandle.get(handle.trim().toLowerCase());

function authHeaders(handle: string): Record<string, string> {
  const token = getSessionToken(handle);
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export const ensureSessionToken = async (handle: string): Promise<string | undefined> => {
  const key = handle.trim().toLowerCase();
  if (!key) return undefined;
  const existing = sessionTokensByHandle.get(key);
  if (existing) return existing;

  return withLocalFallback(
    async () => {
      const response = await API.post<{ username: string; sessionToken?: string }>(
        "/session",
        { username: handle.trim() },
        { baseURL: getApiBaseUrl() }
      );
      if (response.data?.sessionToken) {
        sessionTokensByHandle.set(key, response.data.sessionToken);
        return response.data.sessionToken;
      }
      return undefined;
    },
    () => {
      const token = localEnsureSessionToken(handle);
      if (token) sessionTokensByHandle.set(key, token);
      return token;
    }
  );
};

export const updateLocation = async (data: UpdateLocationData) => {
  const key = data.username.trim().toLowerCase();
  return withLocalFallback(
    async () => {
      const response = await API.post<{ success: boolean; sessionToken?: string }>(
        "/update-location",
        data,
        {
          baseURL: getApiBaseUrl(),
          headers: authHeaders(data.username),
        }
      );
      if (response.data?.sessionToken && key) {
        sessionTokensByHandle.set(key, response.data.sessionToken);
      }
      return response.data;
    },
    () => {
      const result = localUpdateLocation(data);
      if (result.sessionToken && key) {
        sessionTokensByHandle.set(key, result.sessionToken);
      }
      return result;
    }
  );
};

export const fetchNearbyUsers = async (data: NearbyQueryData): Promise<NearbyUser[]> => {
  return withLocalFallback(
    async () => {
      const response = await API.post<NearbyUser[]>("/nearby", data, {
        baseURL: getApiBaseUrl(),
        headers: data.username ? authHeaders(data.username) : {},
      });
      return response.data;
    },
    () => localFetchNearbyUsers(data)
  );
};

export const fetchBlockedUsers = async (me: string): Promise<BlockedPeer[]> => {
  if (!getSessionToken(me)) {
    await ensureSessionToken(me);
  }
  return withLocalFallback(
    async () => {
      const response = await API.get<{ blocked: BlockedPeer[] }>(
        `/blocks/${encodeURIComponent(me)}`,
        {
          baseURL: getApiBaseUrl(),
          headers: authHeaders(me),
        }
      );
      return response.data.blocked ?? [];
    },
    () => localFetchBlockedUsers(me)
  );
};

export const blockPeer = async (
  me: string,
  target: string
): Promise<{ success: boolean; blocked: BlockedPeer; blockedUsers: BlockedPeer[] }> => {
  if (!getSessionToken(me)) {
    await ensureSessionToken(me);
  }
  return withLocalFallback(
    async () => {
      const response = await API.post<{
        success: boolean;
        blocked: BlockedPeer;
        blockedUsers: BlockedPeer[];
      }>(
        "/blocks",
        { username: me, target },
        {
          baseURL: getApiBaseUrl(),
          headers: authHeaders(me),
        }
      );
      return response.data;
    },
    () => localBlockPeer(me, target)
  );
};

export const unblockPeer = async (
  me: string,
  target: string
): Promise<{ success: boolean; blockedUsers: BlockedPeer[] }> => {
  if (!getSessionToken(me)) {
    await ensureSessionToken(me);
  }
  return withLocalFallback(
    async () => {
      const response = await API.delete<{ success: boolean; blockedUsers: BlockedPeer[] }>(
        `/blocks/${encodeURIComponent(me)}/${encodeURIComponent(target)}`,
        {
          baseURL: getApiBaseUrl(),
          headers: authHeaders(me),
        }
      );
      return response.data;
    },
    () => localUnblockPeer(me, target)
  );
};

export const markPresenceOffline = async (
  username: string,
  useBeacon = false
): Promise<void> => {
  const clean = username.trim();
  if (!clean) return;

  if (shouldUseLocalEngine()) {
    localMarkPresenceOffline(clean);
    return;
  }

  const token = getSessionToken(clean);
  if (!token) return;

  const baseUrl = getApiBaseUrl().replace(/\/+$/, "");
  const endpoint = `${baseUrl}/presence/offline`;
  const payload = JSON.stringify({ username: clean, sessionToken: token });

  if (useBeacon && typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
    const blob = new Blob([payload], { type: "application/json" });
    const queued = navigator.sendBeacon(endpoint, blob);
    if (queued) return;
  }

  try {
    await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ username: clean }),
      keepalive: true,
    });
  } catch {
    localMarkPresenceOffline(clean);
  }
};

export const sendChatMessage = async (
  data: ChatRequestData
): Promise<ChatResponseData> => {
  return withLocalFallback(
    async () => {
      const response = await API.post<ChatResponseData>("/chat", data, {
        baseURL: getApiBaseUrl(),
      });
      return response.data;
    },
    () => localSendChatMessage(data)
  );
};

export const fetchLoungeMessages = async (params: {
  latitude: number;
  longitude: number;
  radius: number;
  viewer?: string;
}): Promise<LoungeMessage[]> => {
  const { viewer, ...query } = params;
  return withLocalFallback(
    async () => {
      const response = await API.get<LoungeMessage[]>("/lounge-messages", {
        baseURL: getApiBaseUrl(),
        params: query,
        headers: viewer ? authHeaders(viewer) : {},
      });
      return response.data;
    },
    () => localFetchLoungeMessages(params)
  );
};

export const postLoungeMessage = async (data: {
  senderAlias: string;
  isAnonymous: boolean;
  text: string;
  photoDataUrl?: string;
  latitude: number;
  longitude: number;
}): Promise<LoungeMessage> => {
  return withLocalFallback(
    async () => {
      const response = await API.post<LoungeMessage>("/lounge-messages", data, {
        baseURL: getApiBaseUrl(),
      });
      return response.data;
    },
    () => localPostLoungeMessage(data)
  );
};

export const fetchDirectMessages = async (
  me: string,
  peer: string
): Promise<DirectMessage[]> => {
  if (!getSessionToken(me)) {
    await ensureSessionToken(me);
  }
  return withLocalFallback(
    async () => {
      const response = await API.get<DirectMessage[]>(
        `/dm/${encodeURIComponent(peer)}/${encodeURIComponent(me)}`,
        {
          baseURL: getApiBaseUrl(),
          headers: authHeaders(me),
        }
      );
      return response.data;
    },
    () => localFetchDirectMessages(me, peer)
  );
};

export const postDirectMessage = async (data: {
  from: string;
  to: string;
  isAnonymous: boolean;
  text: string;
  photoDataUrl?: string;
}): Promise<DirectMessage> => {
  if (!getSessionToken(data.from)) {
    await ensureSessionToken(data.from);
  }
  return withLocalFallback(
    async () => {
      const response = await API.post<DirectMessage>("/dm", data, {
        baseURL: getApiBaseUrl(),
        headers: authHeaders(data.from),
      });
      return response.data;
    },
    () => localPostDirectMessage(data)
  );
};

export const fetchDmThreads = async (me: string): Promise<DmThreadSummary[]> => {
  if (!getSessionToken(me)) {
    await ensureSessionToken(me);
  }
  return withLocalFallback(
    async () => {
      const response = await API.get<DmThreadSummary[]>(
        `/dm-threads/${encodeURIComponent(me)}`,
        {
          baseURL: getApiBaseUrl(),
          headers: authHeaders(me),
        }
      );
      return response.data;
    },
    () => localFetchDmThreads(me)
  );
};

export const fetchNotifications = async (
  me: string
): Promise<{ notifications: AppNotification[]; unreadCount: number }> => {
  if (!getSessionToken(me)) {
    await ensureSessionToken(me);
  }
  return withLocalFallback(
    async () => {
      const response = await API.get<{ notifications: AppNotification[]; unreadCount: number }>(
        `/notifications/${encodeURIComponent(me)}`,
        {
          baseURL: getApiBaseUrl(),
          headers: authHeaders(me),
        }
      );
      return response.data;
    },
    () => localFetchNotifications(me)
  );
};

export const markNotificationsRead = async (
  me: string,
  notificationId?: string
): Promise<{ success: boolean; unreadCount: number }> => {
  if (!getSessionToken(me)) {
    await ensureSessionToken(me);
  }
  return withLocalFallback(
    async () => {
      const response = await API.post<{ success: boolean; unreadCount: number }>(
        `/notifications/${encodeURIComponent(me)}/read`,
        notificationId ? { notificationId } : {},
        {
          baseURL: getApiBaseUrl(),
          headers: authHeaders(me),
        }
      );
      return response.data;
    },
    () => localMarkNotificationsRead(me, notificationId)
  );
};

export const fetchCampusMedia = async (params: {
  kind?: MediaKind;
  latitude: number;
  longitude: number;
  radius?: number;
  viewer?: string;
}): Promise<CampusMediaItem[]> => {
  return withLocalFallback(
    async () => {
      const response = await API.get<CampusMediaItem[]>("/media", {
        baseURL: getApiBaseUrl(),
        params,
        headers: params.viewer ? authHeaders(params.viewer) : {},
      });
      return response.data;
    },
    () => localFetchCampusMedia(params)
  );
};

export const uploadCampusMedia = async (data: {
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
}): Promise<CampusMediaItem> => {
  return withLocalFallback(
    async () => {
      const response = await API.post<CampusMediaItem>("/media", data, {
        baseURL: getApiBaseUrl(),
      });
      return response.data;
    },
    () => localUploadCampusMedia(data)
  );
};

export const toggleMediaLike = async (
  mediaId: string,
  viewer: string
): Promise<CampusMediaItem> => {
  return withLocalFallback(
    async () => {
      const response = await API.post<CampusMediaItem>(
        `/media/${encodeURIComponent(mediaId)}/like`,
        { viewer },
        { baseURL: getApiBaseUrl() }
      );
      return response.data;
    },
    () => localToggleMediaLike(mediaId, viewer)
  );
};

export const addMediaComment = async (
  mediaId: string,
  data: { author: string; isAnonymous: boolean; text: string }
): Promise<CampusMediaItem> => {
  return withLocalFallback(
    async () => {
      const response = await API.post<CampusMediaItem>(
        `/media/${encodeURIComponent(mediaId)}/comment`,
        data,
        { baseURL: getApiBaseUrl() }
      );
      return response.data;
    },
    () => localAddMediaComment(mediaId, data)
  );
};
