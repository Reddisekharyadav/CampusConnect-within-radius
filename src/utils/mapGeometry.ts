import type { CampusMediaItem, Coordinates, NearbyUser } from "../types";

const EARTH_RADIUS_METERS = 6371000;
const METERS_PER_DEGREE_LAT = 111320;

export type MapPinCategory = "profile" | "anonymous" | "photo" | "reel" | "search";

export interface MapPinStyleMeta {
  category: MapPinCategory;
  label: string;
  accentHex: string;
  accentDarkHex: string;
  cssClass: string;
}

export const MAP_PIN_STYLES: Record<MapPinCategory, MapPinStyleMeta> = {
  profile: {
    category: "profile",
    label: "Profile users",
    accentHex: "#2563eb",
    accentDarkHex: "#3b82f6",
    cssClass: "cr-pin-profile",
  },
  anonymous: {
    category: "anonymous",
    label: "Anonymous users",
    accentHex: "#7c3aed",
    accentDarkHex: "#a78bfa",
    cssClass: "cr-pin-anonymous",
  },
  photo: {
    category: "photo",
    label: "Campus photos",
    accentHex: "#0d9488",
    accentDarkHex: "#2dd4bf",
    cssClass: "cr-pin-photo",
  },
  reel: {
    category: "reel",
    label: "Media reels",
    accentHex: "#ea580c",
    accentDarkHex: "#fb923c",
    cssClass: "cr-pin-reel",
  },
  search: {
    category: "search",
    label: "Searched location",
    accentHex: "#059669",
    accentDarkHex: "#34d399",
    cssClass: "cr-pin-search",
  },
};

/**
 * Compute geodesic distance between two WGS84 coordinates in whole meters.
 */
export function computeDistanceMeters(a: Coordinates, b: Coordinates): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);

  const sinLat = Math.sin(dLat / 2);
  const sinLon = Math.sin(dLon / 2);
  const h =
    sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLon * sinLon;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
  return Math.round(EARTH_RADIUS_METERS * c);
}

/**
 * Format distance in meters into a compact, readable map badge label.
 */
export function formatMapDistance(distanceMeters?: number | null): string | null {
  if (typeof distanceMeters !== "number" || !Number.isFinite(distanceMeters) || distanceMeters < 0) {
    return null;
  }
  const rounded = Math.round(distanceMeters);
  if (rounded < 5) return "<5m";
  if (rounded < 1000) return `${rounded}m`;
  const km = rounded / 1000;
  return km >= 10 ? `${Math.round(km)}km` : `${km.toFixed(1)}km`;
}

/**
 * Resolve the distance in meters for a nearby user, falling back to coordinate calculation.
 */
export function resolveUserDistanceMeters(
  origin: Coordinates,
  user: NearbyUser
): number | null {
  if (typeof user.distance === "number" && Number.isFinite(user.distance) && user.distance >= 0) {
    return Math.round(user.distance);
  }
  if (typeof user.latitude === "number" && typeof user.longitude === "number") {
    return computeDistanceMeters(origin, {
      latitude: user.latitude,
      longitude: user.longitude,
    });
  }
  return null;
}

/**
 * Resolve the distance in meters for a campus drop, falling back to coordinate calculation.
 */
export function resolveMediaDistanceMeters(
  origin: Coordinates,
  item: CampusMediaItem
): number | null {
  if (typeof item.distance === "number" && Number.isFinite(item.distance) && item.distance >= 0) {
    return Math.round(item.distance);
  }
  if (typeof item.latitude === "number" && typeof item.longitude === "number") {
    return computeDistanceMeters(origin, {
      latitude: item.latitude,
      longitude: item.longitude,
    });
  }
  return null;
}

/**
 * Compute Southwest and Northeast lat/lng bounding box corners enclosing
 * a geographic circle of `radiusMeters` around `center`, expanded by `paddingFactor`
 * so the radius edge and pulse rings fit comfortably inside the map viewport.
 */
export function computeRadiusBounds(
  center: Coordinates,
  radiusMeters: number,
  paddingFactor = 1.18
): [[number, number], [number, number]] {
  const safeRadius = Math.max(10, Math.min(50000, Number.isFinite(radiusMeters) ? radiusMeters : 100));
  const paddedMeters = safeRadius * Math.max(1, paddingFactor);

  const latDelta = paddedMeters / METERS_PER_DEGREE_LAT;
  const cosLat = Math.max(0.01, Math.cos((center.latitude * Math.PI) / 180));
  const lngDelta = paddedMeters / (METERS_PER_DEGREE_LAT * cosLat);

  const south = Math.max(-85, center.latitude - latDelta);
  const north = Math.min(85, center.latitude + latDelta);
  const west = center.longitude - lngDelta;
  const east = center.longitude + lngDelta;

  return [
    [south, west],
    [north, east],
  ];
}

export function getUserPinCategory(user: Pick<NearbyUser, "isAnonymous">): MapPinCategory {
  return user.isAnonymous ? "anonymous" : "profile";
}

export function getMediaPinCategory(item: Pick<CampusMediaItem, "kind">): MapPinCategory {
  return item.kind === "reel" ? "reel" : "photo";
}
