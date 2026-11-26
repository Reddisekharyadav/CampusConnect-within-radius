import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestServer, type RunningTestServer } from "./helpers/testServer";

// Reference point far from seeded demo campus so test users are isolated
const ORIGIN_LAT = 40.7128;
const ORIGIN_LNG = -74.006;
// ~80m north of ORIGIN (~0.00072 deg latitude)
const OFFSET_80M_LAT = 40.71352;
// ~40m north of ORIGIN (~0.00036 deg latitude)
const OFFSET_40M_LAT = 40.71316;

describe("Mutual-Radius Discovery", () => {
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

  it("shows a visible user when both users are within each other's radius", async () => {
    await postJson("/api/update-location", {
      username: "mutual_alice",
      bio: "In range",
      latitude: ORIGIN_LAT,
      longitude: ORIGIN_LNG,
      radius: 200,
      isVisible: true,
    });
    await postJson("/api/update-location", {
      username: "mutual_bob",
      bio: "Also in range",
      latitude: OFFSET_40M_LAT,
      longitude: ORIGIN_LNG,
      radius: 200,
      isVisible: true,
    });

    const { status, data } = await postJson("/api/nearby", {
      username: "mutual_alice",
      latitude: ORIGIN_LAT,
      longitude: ORIGIN_LNG,
      radius: 200,
    });

    expect(status).toBe(200);
    const usernames = (data as Array<{ username: string }>).map((u) => u.username);
    expect(usernames).toContain("mutual_bob");
  });

  it("excludes a user who is outside the requesting user's own radius", async () => {
    await postJson("/api/update-location", {
      username: "far_charlie",
      bio: "80m away",
      latitude: OFFSET_80M_LAT,
      longitude: ORIGIN_LNG,
      radius: 300,
      isVisible: true,
    });

    const { status, data } = await postJson("/api/nearby", {
      username: "mutual_alice",
      latitude: ORIGIN_LAT,
      longitude: ORIGIN_LNG,
      radius: 50,
    });

    expect(status).toBe(200);
    const usernames = (data as Array<{ username: string }>).map((u) => u.username);
    expect(usernames).not.toContain("far_charlie");
  });

  it("enforces mutual-radius rule: excludes a user when requester is outside that user's configured radius", async () => {
    // Dana sets a tight 30m radius, positioned ~80m away from requester
    await postJson("/api/update-location", {
      username: "tight_dana",
      bio: "Only visible within 30m",
      latitude: OFFSET_80M_LAT,
      longitude: ORIGIN_LNG,
      radius: 30,
      isVisible: true,
    });

    // Requester searches with 300m radius (80m <= 300m, but 80m > Dana's 30m)
    const { status, data } = await postJson("/api/nearby", {
      username: "wide_eve",
      latitude: ORIGIN_LAT,
      longitude: ORIGIN_LNG,
      radius: 300,
    });

    expect(status).toBe(200);
    const usernames = (data as Array<{ username: string }>).map((u) => u.username);
    expect(usernames).not.toContain("tight_dana");
  });

  it("excludes users with isVisible set to false", async () => {
    await postJson("/api/update-location", {
      username: "hidden_frank",
      bio: "Stealth mode",
      latitude: OFFSET_40M_LAT,
      longitude: ORIGIN_LNG,
      radius: 200,
      isVisible: false,
    });

    const { status, data } = await postJson("/api/nearby", {
      username: "mutual_alice",
      latitude: ORIGIN_LAT,
      longitude: ORIGIN_LNG,
      radius: 200,
    });

    expect(status).toBe(200);
    const usernames = (data as Array<{ username: string }>).map((u) => u.username);
    expect(usernames).not.toContain("hidden_frank");
  });

  it("excludes the requesting user from their own nearby results", async () => {
    const { status, data } = await postJson("/api/nearby", {
      username: "mutual_alice",
      latitude: ORIGIN_LAT,
      longitude: ORIGIN_LNG,
      radius: 200,
    });

    expect(status).toBe(200);
    const usernames = (data as Array<{ username: string }>).map((u) => u.username);
    expect(usernames).not.toContain("mutual_alice");
  });
});
