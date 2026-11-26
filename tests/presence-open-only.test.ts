import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { io as createSocketClient } from "socket.io-client";
import { startTestServer, type RunningTestServer } from "./helpers/testServer";

// Isolated coordinates far from demo campus so only our test users appear
const TEST_LAT = 28.6139;
const TEST_LNG = 77.209;

async function registerAtTestCampus(baseUrl: string, username: string): Promise<string> {
  const res = await fetch(`${baseUrl}/api/update-location`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      username,
      isAnonymous: true,
      latitude: TEST_LAT,
      longitude: TEST_LNG,
      radius: 200,
      isVisible: true,
    }),
  });
  expect(res.status).toBe(200);
  const data = (await res.json()) as { sessionToken?: string };
  return data.sessionToken!;
}

async function queryNearbyUsernames(baseUrl: string, requester: string): Promise<string[]> {
  const res = await fetch(`${baseUrl}/api/nearby`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      username: requester,
      latitude: TEST_LAT,
      longitude: TEST_LNG,
      radius: 200,
    }),
  });
  expect(res.status).toBe(200);
  const list = (await res.json()) as Array<{ username: string }>;
  return list.map((u) => u.username);
}

describe("Presence Only While App Is Open", () => {
  let srv: RunningTestServer;

  beforeAll(async () => {
    srv = await startTestServer();
  });

  afterAll(async () => {
    await srv.close();
  });

  it("shows a user nearby while open, hides them immediately on close/background, and restores on reopen", async () => {
    const userToken = await registerAtTestCampus(srv.baseUrl, "PresenceUser #601");
    await registerAtTestCampus(srv.baseUrl, "PresenceObserver #602");

    // 1. While open, PresenceUser #601 is visible to nearby observer
    const whileOpen = await queryNearbyUsernames(srv.baseUrl, "PresenceObserver #602");
    expect(whileOpen).toContain("PresenceUser #601");

    // 2. App is backgrounded or closed -> beacon/offline call marks user offline
    const offlineRes = await fetch(`${srv.baseUrl}/api/presence/offline`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: "PresenceUser #601",
        sessionToken: userToken,
      }),
    });
    expect(offlineRes.status).toBe(200);

    // Immediately hidden from nearby discovery
    const afterClose = await queryNearbyUsernames(srv.baseUrl, "PresenceObserver #602");
    expect(afterClose).not.toContain("PresenceUser #601");

    // 3. Re-opening the app sends update-location with token -> visible again
    const reopenRes = await fetch(`${srv.baseUrl}/api/update-location`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({
        username: "PresenceUser #601",
        isAnonymous: true,
        latitude: TEST_LAT,
        longitude: TEST_LNG,
        radius: 200,
        isVisible: true,
      }),
    });
    expect(reopenRes.status).toBe(200);

    const afterReopen = await queryNearbyUsernames(srv.baseUrl, "PresenceObserver #602");
    expect(afterReopen).toContain("PresenceUser #601");
  });

  it("rejects unauthenticated or forged offline presence requests", async () => {
    const otherToken = await registerAtTestCampus(srv.baseUrl, "PresenceOther #610");
    await registerAtTestCampus(srv.baseUrl, "PresenceProtected #611");

    const unauthRes = await fetch(`${srv.baseUrl}/api/presence/offline`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "PresenceProtected #611" }),
    });
    expect(unauthRes.status).toBe(401);

    const forgedRes = await fetch(`${srv.baseUrl}/api/presence/offline`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${otherToken}`,
      },
      body: JSON.stringify({ username: "PresenceProtected #611" }),
    });
    expect(forgedRes.status).toBe(403);
  });

  it("automatically hides a user from nearby when their live socket disconnects (app closed)", async () => {
    const socketUserToken = await registerAtTestCampus(srv.baseUrl, "SocketUser #620");
    await registerAtTestCampus(srv.baseUrl, "SocketObserver #621");

    const socket = createSocketClient(srv.baseUrl, {
      transports: ["websocket"],
      reconnection: false,
    });

    await new Promise<void>((resolve, reject) => {
      socket.once("connect", () => {
        socket.emit("register", {
          username: "SocketUser #620",
          sessionToken: socketUserToken,
          lat: TEST_LAT,
          lng: TEST_LNG,
          radius: 200,
          isVisible: true,
          isAnonymous: true,
        });
        setTimeout(resolve, 100);
      });
      socket.once("connect_error", reject);
    });

    // Visible while connected
    const visibleBefore = await queryNearbyUsernames(srv.baseUrl, "SocketObserver #621");
    expect(visibleBefore).toContain("SocketUser #620");

    // Disconnect socket (simulates closing app/tab)
    socket.disconnect();
    await new Promise((r) => setTimeout(r, 150));

    // Automatically hidden after disconnect
    const visibleAfter = await queryNearbyUsernames(srv.baseUrl, "SocketObserver #621");
    expect(visibleAfter).not.toContain("SocketUser #620");
  });
});
