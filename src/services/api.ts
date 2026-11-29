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

function getDefaultBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL;
  // Guard against stale localhost:5000 config when hosted on HTTPS
  if (
    configured &&
    typeof window !== "undefined" &&
    window.location.protocol === "https:" &&
    /^http:\/\/(localhost|127\.0\.0\.1)/i.test(configured)
  ) {
    return "/api";
  }
  return configured || "/api";
}

function getApiBaseUrl(): string {
  if (import.meta.env.VITE_IS_EXTENSION === "true") {
    try {
      const stored = localStorage.getItem("campusradius_api_url");
      if (stored) return stored;
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }
  return getDefaultBaseUrl();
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
};

export const updateLocation = async (data: UpdateLocationData) => {
  const key = data.username.trim().toLowerCase();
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
};

export const fetchNearbyUsers = async (data: NearbyQueryData): Promise<NearbyUser[]> => {
  const response = await API.post<NearbyUser[]>("/nearby", data, {
    baseURL: getApiBaseUrl(),
    headers: data.username ? authHeaders(data.username) : {},
  });
  return response.data;
};

export const fetchBlockedUsers = async (me: string): Promise<BlockedPeer[]> => {
  if (!getSessionToken(me)) {
    await ensureSessionToken(me);
  }
  const response = await API.get<{ blocked: BlockedPeer[] }>(
    `/blocks/${encodeURIComponent(me)}`,
    {
      baseURL: getApiBaseUrl(),
      headers: authHeaders(me),
    }
  );
  return response.data.blocked ?? [];
};

export const blockPeer = async (
  me: string,
  target: string
): Promise<{ success: boolean; blocked: BlockedPeer; blockedUsers: BlockedPeer[] }> => {
  if (!getSessionToken(me)) {
    await ensureSessionToken(me);
  }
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
};

export const unblockPeer = async (
  me: string,
  target: string
): Promise<{ success: boolean; blockedUsers: BlockedPeer[] }> => {
  if (!getSessionToken(me)) {
    await ensureSessionToken(me);
  }
  const response = await API.delete<{ success: boolean; blockedUsers: BlockedPeer[] }>(
    `/blocks/${encodeURIComponent(me)}/${encodeURIComponent(target)}`,
    {
      baseURL: getApiBaseUrl(),
      headers: authHeaders(me),
    }
  );
  return response.data;
};

export const markPresenceOffline = async (
  username: string,
  useBeacon = false
): Promise<void> => {
  const clean = username.trim();
  const token = getSessionToken(clean);
  if (!clean || !token) return;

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
    // Best-effort offline signal on page close/background
  }
};

export const sendChatMessage = async (
  data: ChatRequestData
): Promise<ChatResponseData> => {
  const response = await API.post<ChatResponseData>("/chat", data, {
    baseURL: getApiBaseUrl(),
  });
  return response.data;
};

export const fetchLoungeMessages = async (params: {
  latitude: number;
  longitude: number;
  radius: number;
  viewer?: string;
}): Promise<LoungeMessage[]> => {
  const { viewer, ...query } = params;
  const response = await API.get<LoungeMessage[]>("/lounge-messages", {
    baseURL: getApiBaseUrl(),
    params: query,
    headers: viewer ? authHeaders(viewer) : {},
  });
  return response.data;
};

export const postLoungeMessage = async (data: {
  senderAlias: string;
  isAnonymous: boolean;
  text: string;
  photoDataUrl?: string;
  latitude: number;
  longitude: number;
}): Promise<LoungeMessage> => {
  const response = await API.post<LoungeMessage>("/lounge-messages", data, {
    baseURL: getApiBaseUrl(),
  });
  return response.data;
};

export const fetchDirectMessages = async (
  me: string,
  peer: string
): Promise<DirectMessage[]> => {
  if (!getSessionToken(me)) {
    await ensureSessionToken(me);
  }
  const response = await API.get<DirectMessage[]>(
    `/dm/${encodeURIComponent(peer)}/${encodeURIComponent(me)}`,
    {
      baseURL: getApiBaseUrl(),
      headers: authHeaders(me),
    }
  );
  return response.data;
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
  const response = await API.post<DirectMessage>("/dm", data, {
    baseURL: getApiBaseUrl(),
    headers: authHeaders(data.from),
  });
  return response.data;
};

export const fetchDmThreads = async (me: string): Promise<DmThreadSummary[]> => {
  if (!getSessionToken(me)) {
    await ensureSessionToken(me);
  }
  const response = await API.get<DmThreadSummary[]>(
    `/dm-threads/${encodeURIComponent(me)}`,
    {
      baseURL: getApiBaseUrl(),
      headers: authHeaders(me),
    }
  );
  return response.data;
};

export const fetchNotifications = async (
  me: string
): Promise<{ notifications: AppNotification[]; unreadCount: number }> => {
  if (!getSessionToken(me)) {
    await ensureSessionToken(me);
  }
  const response = await API.get<{ notifications: AppNotification[]; unreadCount: number }>(
    `/notifications/${encodeURIComponent(me)}`,
    {
      baseURL: getApiBaseUrl(),
      headers: authHeaders(me),
    }
  );
  return response.data;
};

export const markNotificationsRead = async (
  me: string,
  notificationId?: string
): Promise<{ success: boolean; unreadCount: number }> => {
  if (!getSessionToken(me)) {
    await ensureSessionToken(me);
  }
  const response = await API.post<{ success: boolean; unreadCount: number }>(
    `/notifications/${encodeURIComponent(me)}/read`,
    notificationId ? { notificationId } : {},
    {
      baseURL: getApiBaseUrl(),
      headers: authHeaders(me),
    }
  );
  return response.data;
};

export const fetchCampusMedia = async (params: {
  kind?: MediaKind;
  latitude: number;
  longitude: number;
  radius?: number;
  viewer?: string;
}): Promise<CampusMediaItem[]> => {
  const response = await API.get<CampusMediaItem[]>("/media", {
    baseURL: getApiBaseUrl(),
    params,
    headers: params.viewer ? authHeaders(params.viewer) : {},
  });
  return response.data;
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
  const response = await API.post<CampusMediaItem>("/media", data, {
    baseURL: getApiBaseUrl(),
  });
  return response.data;
};

export const toggleMediaLike = async (
  mediaId: string,
  viewer: string
): Promise<CampusMediaItem> => {
  const response = await API.post<CampusMediaItem>(
    `/media/${encodeURIComponent(mediaId)}/like`,
    { viewer },
    { baseURL: getApiBaseUrl() }
  );
  return response.data;
};

export const addMediaComment = async (
  mediaId: string,
  data: { author: string; isAnonymous: boolean; text: string }
): Promise<CampusMediaItem> => {
  const response = await API.post<CampusMediaItem>(
    `/media/${encodeURIComponent(mediaId)}/comment`,
    data,
    { baseURL: getApiBaseUrl() }
  );
  return response.data;
};
