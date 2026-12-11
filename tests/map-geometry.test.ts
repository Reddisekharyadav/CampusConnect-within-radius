import { describe, expect, it } from "vitest";
import {
  computeDistanceMeters,
  computeRadiusBounds,
  formatMapDistance,
  getMediaPinCategory,
  getUserPinCategory,
  MAP_PIN_STYLES,
  resolveMediaDistanceMeters,
  resolveUserDistanceMeters,
} from "../src/utils/mapGeometry";
import type { CampusMediaItem, Coordinates, NearbyUser } from "../src/types";

const CAMPUS_CENTER: Coordinates = {
  latitude: 17.385,
  longitude: 78.4867,
};

describe("Map Geometry, Bounds & Color-Coded Pin Helpers", () => {
  it("formats compact distance badge labels accurately across meter and kilometer ranges", () => {
    expect(formatMapDistance(0)).toBe("<5m");
    expect(formatMapDistance(4)).toBe("<5m");
    expect(formatMapDistance(45.4)).toBe("45m");
    expect(formatMapDistance(999)).toBe("999m");
    expect(formatMapDistance(1250)).toBe("1.3km");
    expect(formatMapDistance(12400)).toBe("12km");
    expect(formatMapDistance(undefined)).toBeNull();
    expect(formatMapDistance(-10)).toBeNull();
    expect(formatMapDistance(Number.NaN)).toBeNull();
  });

  it("computes geodesic distance and resolves fallback distances for users and campus drops", () => {
    // ~111m north of CAMPUS_CENTER
    const northSpot: Coordinates = {
      latitude: CAMPUS_CENTER.latitude + 0.001,
      longitude: CAMPUS_CENTER.longitude,
    };
    const meters = computeDistanceMeters(CAMPUS_CENTER, northSpot);
    expect(meters).toBeGreaterThanOrEqual(105);
    expect(meters).toBeLessThanOrEqual(116);

    const userWithDistance: NearbyUser = {
      username: "aisha_cse",
      bio: "",
      distance: 42,
      latitude: northSpot.latitude,
      longitude: northSpot.longitude,
    };
    expect(resolveUserDistanceMeters(CAMPUS_CENTER, userWithDistance)).toBe(42);

    const mediaWithoutPrecomputedDistance: CampusMediaItem = {
      id: "drop-1",
      kind: "photo",
      author: "rahul_design",
      isAnonymous: false,
      caption: "Library steps",
      spotLabel: "Central Library",
      latitude: northSpot.latitude,
      longitude: northSpot.longitude,
      likes: 1,
      comments: [],
      createdAt: "2026-12-09T09:00:00.000Z",
    };
    const resolvedMediaDist = resolveMediaDistanceMeters(
      CAMPUS_CENTER,
      mediaWithoutPrecomputedDistance
    );
    expect(resolvedMediaDist).toBe(meters);
  });

  it("computes expanding geographic bounds that enclose the user radius circle with padding", () => {
    const smallBounds = computeRadiusBounds(CAMPUS_CENTER, 50);
    const largeBounds = computeRadiusBounds(CAMPUS_CENTER, 400);

    const [[s1, w1], [n1, e1]] = smallBounds;
    const [[s2, w2], [n2, e2]] = largeBounds;

    // Centered symmetrically around the user's location
    expect((s1 + n1) / 2).toBeCloseTo(CAMPUS_CENTER.latitude, 6);
    expect((w1 + e1) / 2).toBeCloseTo(CAMPUS_CENTER.longitude, 6);

    // Larger radius strictly encloses smaller radius bounds
    expect(s2).toBeLessThan(s1);
    expect(n2).toBeGreaterThan(n1);
    expect(w2).toBeLessThan(w1);
    expect(e2).toBeGreaterThan(e1);

    // North edge distance should exceed the requested radius due to padding factor
    const edgeDistance = computeDistanceMeters(CAMPUS_CENTER, {
      latitude: n2,
      longitude: CAMPUS_CENTER.longitude,
    });
    expect(edgeDistance).toBeGreaterThan(400);
    expect(edgeDistance).toBeLessThan(520);
  });

  it("assigns distinct color-coded pin categories for profile users, anonymous users, photos, and reels", () => {
    const profileCat = getUserPinCategory({ isAnonymous: false });
    const anonCat = getUserPinCategory({ isAnonymous: true });
    const photoCat = getMediaPinCategory({ kind: "photo" });
    const reelCat = getMediaPinCategory({ kind: "reel" });

    expect(profileCat).toBe("profile");
    expect(anonCat).toBe("anonymous");
    expect(photoCat).toBe("photo");
    expect(reelCat).toBe("reel");

    // Ensure all four categories have unique accent colors and CSS classes
    const accents = new Set([
      MAP_PIN_STYLES[profileCat].accentHex,
      MAP_PIN_STYLES[anonCat].accentHex,
      MAP_PIN_STYLES[photoCat].accentHex,
      MAP_PIN_STYLES[reelCat].accentHex,
    ]);
    expect(accents.size).toBe(4);
  });
});
