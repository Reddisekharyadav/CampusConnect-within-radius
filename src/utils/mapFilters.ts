import type { CampusMediaItem, NearbyUser } from "../types";

export interface MapEntityFilters {
  namedUsers: boolean;
  anonymousUsers: boolean;
  photos: boolean;
  reels: boolean;
  radiusRing: boolean;
}

export const DEFAULT_MAP_FILTERS: MapEntityFilters = {
  namedUsers: true,
  anonymousUsers: true,
  photos: true,
  reels: true,
  radiusRing: true,
};

export const MAP_FILTERS_STORAGE_KEY = "campusradius_map_filters_v1";

export function loadMapFilters(): MapEntityFilters {
  if (typeof window === "undefined") return { ...DEFAULT_MAP_FILTERS };
  try {
    const raw = window.localStorage.getItem(MAP_FILTERS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_MAP_FILTERS };
    const parsed = JSON.parse(raw) as Partial<Record<keyof MapEntityFilters, unknown>>;
    if (!parsed || typeof parsed !== "object") return { ...DEFAULT_MAP_FILTERS };
    return {
      namedUsers:
        typeof parsed.namedUsers === "boolean"
          ? parsed.namedUsers
          : DEFAULT_MAP_FILTERS.namedUsers,
      anonymousUsers:
        typeof parsed.anonymousUsers === "boolean"
          ? parsed.anonymousUsers
          : DEFAULT_MAP_FILTERS.anonymousUsers,
      photos:
        typeof parsed.photos === "boolean" ? parsed.photos : DEFAULT_MAP_FILTERS.photos,
      reels: typeof parsed.reels === "boolean" ? parsed.reels : DEFAULT_MAP_FILTERS.reels,
      radiusRing:
        typeof parsed.radiusRing === "boolean"
          ? parsed.radiusRing
          : DEFAULT_MAP_FILTERS.radiusRing,
    };
  } catch {
    return { ...DEFAULT_MAP_FILTERS };
  }
}

export function saveMapFilters(filters: MapEntityFilters): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MAP_FILTERS_STORAGE_KEY, JSON.stringify(filters));
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

export function filterMapNearbyUsers(
  users: NearbyUser[],
  filters: MapEntityFilters
): NearbyUser[] {
  return users.filter((user) =>
    user.isAnonymous ? filters.anonymousUsers : filters.namedUsers
  );
}

export function filterMapMediaItems(
  items: CampusMediaItem[],
  filters: MapEntityFilters
): CampusMediaItem[] {
  return items.filter((item) =>
    item.kind === "reel" ? filters.reels : filters.photos
  );
}

export function countHiddenMapFilters(filters: MapEntityFilters): number {
  let hidden = 0;
  if (!filters.namedUsers) hidden += 1;
  if (!filters.anonymousUsers) hidden += 1;
  if (!filters.photos) hidden += 1;
  if (!filters.reels) hidden += 1;
  if (!filters.radiusRing) hidden += 1;
  return hidden;
}
