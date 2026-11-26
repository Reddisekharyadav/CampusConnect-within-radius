import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestServer, type RunningTestServer } from "./helpers/testServer";

const DEMO_LAT = 17.385;
const DEMO_LNG = 78.4867;

describe("Coarse & Demo Location Handling", () => {
  let srv: RunningTestServer;

  beforeAll(async () => {
    srv = await startTestServer();
  });

  afterAll(async () => {
    await srv.close();
  });

  async function postJson(endpoint: string, body: Record<string, unknown>) {
    const res = await fetch(`${srv.baseUrl}${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: res.status, data: await res.json() };
  }

  it("returns pre-seeded demo campus users sorted by ascending distance at demo coordinates", async () => {
    const { status, data } = await postJson("/api/nearby", {
      username: "demo_tester",
      latitude: DEMO_LAT,
      longitude: DEMO_LNG,
      radius: 200,
    });

    expect(status).toBe(200);
    const users = data as Array<{ username: string; distance: number }>;
    expect(users.length).toBeGreaterThanOrEqual(4);

    for (let i = 1; i < users.length; i++) {
      expect(users[i].distance).toBeGreaterThanOrEqual(users[i - 1].distance);
    }
  });

  it("returns no demo campus users when querying from a distant location", async () => {
    const { status, data } = await postJson("/api/nearby", {
      username: "remote_tester",
      latitude: 51.5074,
      longitude: -0.1278,
      radius: 500,
    });

    expect(status).toBe(200);
    expect(data).toEqual([]);
  });

  it("masks personal profile fields for anonymous users while preserving location distance", async () => {
    await postJson("/api/update-location", {
      username: "Wanderer #901",
      bio: "Should never be exposed when anonymous",
      vibe: "Coffee break",
      isAnonymous: true,
      socialLinks: { instagram: "@secret_ig" },
      latitude: DEMO_LAT + 0.0002,
      longitude: DEMO_LNG,
      radius: 200,
      isVisible: true,
    });

    const { status, data } = await postJson("/api/nearby", {
      username: "observer_user",
      latitude: DEMO_LAT,
      longitude: DEMO_LNG,
      radius: 200,
    });

    expect(status).toBe(200);
    const anonUser = (
      data as Array<{
        username: string;
        isAnonymous?: boolean;
        bio: string;
        fullName?: string;
        instagram?: string;
        distance: number;
      }>
    ).find((u) => u.username === "Wanderer #901");

    expect(anonUser).toBeDefined();
    expect(anonUser?.isAnonymous).toBe(true);
    expect(anonUser?.bio).toBe("");
    expect(anonUser?.fullName).toBeUndefined();
    expect(anonUser?.instagram).toBeUndefined();
    expect(typeof anonUser?.distance).toBe("number");
  });

  it("rejects out-of-range and non-numeric coordinates with HTTP 400", async () => {
    const badCoords = [
      { latitude: 95, longitude: 0 },
      { latitude: -91, longitude: 0 },
      { latitude: 0, longitude: 185 },
      { latitude: "17.385", longitude: "78.4867" },
      { latitude: null, longitude: null },
    ];

    for (const pair of badCoords) {
      const updateRes = await postJson("/api/update-location", {
        username: "bad_coord_user",
        bio: "",
        ...pair,
        radius: 100,
        isVisible: true,
      });
      expect(updateRes.status).toBe(400);

      const nearbyRes = await postJson("/api/nearby", {
        username: "bad_coord_user",
        ...pair,
        radius: 100,
      });
      expect(nearbyRes.status).toBe(400);
    }
  });
});
