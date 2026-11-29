import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { io as ioClient, type Socket } from "socket.io-client";
import { startTestServer, type RunningTestServer } from "./helpers/testServer";

// Isolated coordinates far from seeded demo users
const BASE_LAT = 37.7749;
const BASE_LNG = -122.4194;
const NEAR_LAT = 37.7752; // ~33m north

async function registerUser(
  baseUrl: string,
  username: string,
  lat = BASE_LAT,
  lng = BASE_LNG
): Promise<string> {
  const res = await fetch(`${baseUrl}/api/update-location`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      username,
      bio: `Bio for ${username}`,
      isAnonymous: false,
      latitude: lat,
      longitude: lng,
      radius: 300,
      isVisible: true,
    }),
  });
  expect(res.status).toBe(200);
  const data = (await res.json()) as { sessionToken?: string };
  expect(typeof data.sessionToken).toBe("string");
  return data.sessionToken!;
}

async function fetchNearby(
  baseUrl: string,
  username: string,
  token: string,
  lat = BASE_LAT,
  lng = BASE_LNG
): Promise<Array<{ username: string }>> {
  const res = await fetch(`${baseUrl}/api/nearby`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      username,
      latitude: lat,
      longitude: lng,
      radius: 300,
    }),
  });
  expect(res.status).toBe(200);
  return (await res.json()) as Array<{ username: string }>;
}

describe("Peer Blocking (Map, Nearby List, Direct Messages & Real-Time)", () => {
  let srv: RunningTestServer;

  beforeAll(async () => {
    srv = await startTestServer();
  });

  afterAll(async () => {
    await srv.close();
  });

  it("hides blocked peers from nearby discovery (map & list) in both directions and restores them on unblock", async () => {
    const aliceToken = await registerUser(srv.baseUrl, "block_alice", BASE_LAT, BASE_LNG);
    const bobToken = await registerUser(srv.baseUrl, "block_bob", NEAR_LAT, BASE_LNG);

    // Initially both appear in each other's nearby results
    const aliceBefore = await fetchNearby(srv.baseUrl, "block_alice", aliceToken);
    const bobBefore = await fetchNearby(srv.baseUrl, "block_bob", bobToken, NEAR_LAT, BASE_LNG);
    expect(aliceBefore.map((u) => u.username)).toContain("block_bob");
    expect(bobBefore.map((u) => u.username)).toContain("block_alice");

    // Alice blocks Bob
    const blockRes = await fetch(`${srv.baseUrl}/api/blocks`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({ username: "block_alice", target: "block_bob" }),
    });
    expect(blockRes.status).toBe(201);
    const blockBody = (await blockRes.json()) as {
      success: boolean;
      blockedUsers: Array<{ username: string }>;
    };
    expect(blockBody.success).toBe(true);
    expect(blockBody.blockedUsers.map((b) => b.username)).toContain("block_bob");

    // Neither appears in the other's nearby/map results
    const aliceAfter = await fetchNearby(srv.baseUrl, "block_alice", aliceToken);
    const bobAfter = await fetchNearby(srv.baseUrl, "block_bob", bobToken, NEAR_LAT, BASE_LNG);
    expect(aliceAfter.map((u) => u.username)).not.toContain("block_bob");
    expect(bobAfter.map((u) => u.username)).not.toContain("block_alice");

    // Bob's own blocked list remains empty (does not leak who blocked him)
    const bobBlocksRes = await fetch(`${srv.baseUrl}/api/blocks/block_bob`, {
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    expect(bobBlocksRes.status).toBe(200);
    const bobBlocks = (await bobBlocksRes.json()) as { blocked: Array<{ username: string }> };
    expect(bobBlocks.blocked).toHaveLength(0);

    // Alice unblocks Bob -> both visible nearby again
    const unblockRes = await fetch(
      `${srv.baseUrl}/api/blocks/${encodeURIComponent("block_alice")}/${encodeURIComponent("block_bob")}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${aliceToken}` },
      }
    );
    expect(unblockRes.status).toBe(200);

    const aliceRestored = await fetchNearby(srv.baseUrl, "block_alice", aliceToken);
    const bobRestored = await fetchNearby(srv.baseUrl, "block_bob", bobToken, NEAR_LAT, BASE_LNG);
    expect(aliceRestored.map((u) => u.username)).toContain("block_bob");
    expect(bobRestored.map((u) => u.username)).toContain("block_alice");
  });

  it("removes blocked peers from DM threads, blocks DM reads/sends in both directions, and suppresses notifications", async () => {
    const claraToken = await registerUser(srv.baseUrl, "dm_clara", BASE_LAT, BASE_LNG);
    const danToken = await registerUser(srv.baseUrl, "dm_dan", NEAR_LAT, BASE_LNG);

    // Clara sends an opener to Dan, Dan replies -> unlocked thread + notifications
    const openerRes = await fetch(`${srv.baseUrl}/api/dm`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${claraToken}`,
      },
      body: JSON.stringify({
        from: "dm_clara",
        to: "dm_dan",
        isAnonymous: false,
        text: "Hey Dan!",
      }),
    });
    expect(openerRes.status).toBe(201);

    const replyRes = await fetch(`${srv.baseUrl}/api/dm`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${danToken}`,
      },
      body: JSON.stringify({
        from: "dm_dan",
        to: "dm_clara",
        isAnonymous: false,
        text: "Hey Clara!",
      }),
    });
    expect(replyRes.status).toBe(201);

    // Both see the thread initially
    const claraThreadsBefore = (await (
      await fetch(`${srv.baseUrl}/api/dm-threads/dm_clara`, {
        headers: { Authorization: `Bearer ${claraToken}` },
      })
    ).json()) as Array<{ peer: string }>;
    expect(claraThreadsBefore.map((t) => t.peer)).toContain("dm_dan");

    // Clara blocks Dan
    const blockRes = await fetch(`${srv.baseUrl}/api/blocks`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${claraToken}`,
      },
      body: JSON.stringify({ username: "dm_clara", target: "dm_dan" }),
    });
    expect(blockRes.status).toBe(201);

    // Thread disappears from both Clara's and Dan's DM thread lists
    const claraThreadsAfter = (await (
      await fetch(`${srv.baseUrl}/api/dm-threads/dm_clara`, {
        headers: { Authorization: `Bearer ${claraToken}` },
      })
    ).json()) as Array<{ peer: string }>;
    const danThreadsAfter = (await (
      await fetch(`${srv.baseUrl}/api/dm-threads/dm_dan`, {
        headers: { Authorization: `Bearer ${danToken}` },
      })
    ).json()) as Array<{ peer: string }>;
    expect(claraThreadsAfter.map((t) => t.peer)).not.toContain("dm_dan");
    expect(danThreadsAfter.map((t) => t.peer)).not.toContain("dm_clara");

    // Direct message thread read is forbidden
    const readBlockedRes = await fetch(`${srv.baseUrl}/api/dm/dm_dan/dm_clara`, {
      headers: { Authorization: `Bearer ${claraToken}` },
    });
    expect(readBlockedRes.status).toBe(403);
    const readBlockedBody = (await readBlockedRes.json()) as { code?: string };
    expect(readBlockedBody.code).toBe("USER_BLOCKED");

    // Dan cannot send a message to Clara, and Clara cannot message Dan while blocked
    const danSendRes = await fetch(`${srv.baseUrl}/api/dm`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${danToken}`,
      },
      body: JSON.stringify({
        from: "dm_dan",
        to: "dm_clara",
        isAnonymous: false,
        text: "Are you still there?",
      }),
    });
    expect(danSendRes.status).toBe(403);
    expect(((await danSendRes.json()) as { code?: string }).code).toBe("USER_BLOCKED");

    const claraSendRes = await fetch(`${srv.baseUrl}/api/dm`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${claraToken}`,
      },
      body: JSON.stringify({
        from: "dm_clara",
        to: "dm_dan",
        isAnonymous: false,
        text: "Test while blocked",
      }),
    });
    expect(claraSendRes.status).toBe(403);

    // Existing notifications from Dan are hidden from Clara's notification feed
    const claraNotifs = (await (
      await fetch(`${srv.baseUrl}/api/notifications/dm_clara`, {
        headers: { Authorization: `Bearer ${claraToken}` },
      })
    ).json()) as { notifications: Array<{ from: string }> };
    expect(claraNotifs.notifications.map((n) => n.from)).not.toContain("dm_dan");
  });

  it("enforces authentication, ownership, and input validation on /api/blocks endpoints", async () => {
    const eveToken = await registerUser(srv.baseUrl, "auth_eve", BASE_LAT, BASE_LNG);
    const frankToken = await registerUser(srv.baseUrl, "auth_frank", NEAR_LAT, BASE_LNG);

    // Unauthenticated requests are rejected with 401
    expect((await fetch(`${srv.baseUrl}/api/blocks/auth_eve`)).status).toBe(401);
    expect(
      (
        await fetch(`${srv.baseUrl}/api/blocks`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: "auth_eve", target: "auth_frank" }),
        })
      ).status
    ).toBe(401);

    // Frank cannot view or mutate Eve's block list (403)
    expect(
      (
        await fetch(`${srv.baseUrl}/api/blocks/auth_eve`, {
          headers: { Authorization: `Bearer ${frankToken}` },
        })
      ).status
    ).toBe(403);
    expect(
      (
        await fetch(`${srv.baseUrl}/api/blocks`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${frankToken}`,
          },
          body: JSON.stringify({ username: "auth_eve", target: "auth_frank" }),
        })
      ).status
    ).toBe(403);

    // Self-blocking is rejected with 400
    const selfBlockRes = await fetch(`${srv.baseUrl}/api/blocks`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${eveToken}`,
      },
      body: JSON.stringify({ username: "auth_eve", target: "auth_eve" }),
    });
    expect(selfBlockRes.status).toBe(400);
  });

  it("emits privacy-preserving offline/unavailable socket events on block and stops real-time nearby updates", async () => {
    const graceToken = await registerUser(srv.baseUrl, "rt_grace", BASE_LAT, BASE_LNG);
    const henryToken = await registerUser(srv.baseUrl, "rt_henry", NEAR_LAT, BASE_LNG);

    const henrySocket: Socket = ioClient(srv.baseUrl, { transports: ["websocket"] });
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("Socket connect timeout")), 4000);
        henrySocket.on("connect", () => {
          clearTimeout(timer);
          resolve();
        });
      });

      henrySocket.emit("register", {
        username: "rt_henry",
        sessionToken: henryToken,
        lat: NEAR_LAT,
        lng: BASE_LNG,
        radius: 300,
        isVisible: true,
      });

      // Give server a moment to join user room
      await new Promise((r) => setTimeout(r, 120));

      const unavailablePromise = new Promise<{ username?: string }>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("peer:unavailable timeout")), 4000);
        henrySocket.once("peer:unavailable", (payload: { username?: string }) => {
          clearTimeout(timer);
          resolve(payload);
        });
      });

      // Grace blocks Henry
      const blockRes = await fetch(`${srv.baseUrl}/api/blocks`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${graceToken}`,
        },
        body: JSON.stringify({ username: "rt_grace", target: "rt_henry" }),
      });
      expect(blockRes.status).toBe(201);

      const unavailableEvent = await unavailablePromise;
      expect(unavailableEvent.username).toBe("rt_grace");

      // Subsequent location updates by Grace must NOT trigger nearby_change for Henry
      let receivedGraceUpdate = false;
      henrySocket.on("nearby_change", (ev: { type?: string; user?: { username?: string } }) => {
        if (ev.type === "update" && ev.user?.username === "rt_grace") {
          receivedGraceUpdate = true;
        }
      });

      await fetch(`${srv.baseUrl}/api/update-location`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${graceToken}`,
        },
        body: JSON.stringify({
          username: "rt_grace",
          bio: "Moved slightly",
          isAnonymous: false,
          latitude: BASE_LAT + 0.00005,
          longitude: BASE_LNG,
          radius: 300,
          isVisible: true,
        }),
      });

      await new Promise((r) => setTimeout(r, 250));
      expect(receivedGraceUpdate).toBe(false);
    } finally {
      henrySocket.disconnect();
    }
  });
});
