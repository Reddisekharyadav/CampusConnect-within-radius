import { describe, expect, it } from "vitest";
import {
  countHiddenMapFilters,
  DEFAULT_MAP_FILTERS,
  filterMapMediaItems,
  filterMapNearbyUsers,
  type MapEntityFilters,
} from "../src/utils/mapFilters";
import type { CampusMediaItem, NearbyUser } from "../src/types";

const SAMPLE_USERS: NearbyUser[] = [
  {
    username: "aisha_cse",
    fullName: "Aisha Khan",
    bio: "Studying in library",
    distance: 45,
    isAnonymous: false,
    latitude: 17.3852,
    longitude: 78.4869,
  },
  {
    username: "Nearby Ghost #204",
    bio: "",
    distance: 62,
    isAnonymous: true,
    latitude: 17.3847,
    longitude: 78.4868,
  },
  {
    username: "rahul_design",
    fullName: "Rahul Mehta",
    bio: "UI/UX club",
    distance: 88,
    isAnonymous: false,
    latitude: 17.3848,
    longitude: 78.4864,
  },
];

const SAMPLE_MEDIA: CampusMediaItem[] = [
  {
    id: "photo-1",
    kind: "photo",
    author: "rahul_design",
    isAnonymous: false,
    caption: "Library study desk",
    spotLabel: "Central Library",
    latitude: 17.3851,
    longitude: 78.4868,
    likes: 3,
    comments: [],
    createdAt: "2026-11-28T10:00:00.000Z",
  },
  {
    id: "reel-1",
    kind: "reel",
    author: "arjun_music",
    isAnonymous: false,
    caption: "Acoustic sunset jam",
    spotLabel: "Amphitheatre",
    latitude: 17.3845,
    longitude: 78.487,
    likes: 5,
    comments: [],
    createdAt: "2026-11-28T10:05:00.000Z",
  },
];

describe("Map Entity Filter Overlay Helpers", () => {
  it("shows all users and media entities by default", () => {
    expect(filterMapNearbyUsers(SAMPLE_USERS, DEFAULT_MAP_FILTERS)).toHaveLength(3);
    expect(filterMapMediaItems(SAMPLE_MEDIA, DEFAULT_MAP_FILTERS)).toHaveLength(2);
    expect(countHiddenMapFilters(DEFAULT_MAP_FILTERS)).toBe(0);
  });

  it("hides Anonymous Users while keeping Profile Users visible", () => {
    const filters: MapEntityFilters = {
      ...DEFAULT_MAP_FILTERS,
      anonymousUsers: false,
    };
    const visible = filterMapNearbyUsers(SAMPLE_USERS, filters);
    expect(visible.map((u) => u.username)).toEqual(["aisha_cse", "rahul_design"]);
    expect(countHiddenMapFilters(filters)).toBe(1);
  });

  it("hides Media Reels while keeping Campus Photos visible", () => {
    const filters: MapEntityFilters = {
      ...DEFAULT_MAP_FILTERS,
      reels: false,
    };
    const visible = filterMapMediaItems(SAMPLE_MEDIA, filters);
    expect(visible.map((m) => m.id)).toEqual(["photo-1"]);
    expect(countHiddenMapFilters(filters)).toBe(1);
  });

  it("supports a People-only view that hides both Photos and Media Reels", () => {
    const peopleOnly: MapEntityFilters = {
      ...DEFAULT_MAP_FILTERS,
      photos: false,
      reels: false,
    };
    expect(filterMapNearbyUsers(SAMPLE_USERS, peopleOnly)).toHaveLength(3);
    expect(filterMapMediaItems(SAMPLE_MEDIA, peopleOnly)).toHaveLength(0);
    expect(countHiddenMapFilters(peopleOnly)).toBe(2);
  });
});
