import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestServer, type RunningTestServer } from "./helpers/testServer";

async function registerUser(baseUrl: string, username: string): Promise<string> {
  const res = await fetch(`${baseUrl}/api/update-location`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      username,
      isAnonymous: true,
      latitude: 17.385,
      longitude: 78.4867,
      radius: 200,
      isVisible: true,
    }),
  });
  expect(res.status).toBe(200);
  const data = (await res.json()) as { sessionToken?: string };
  return data.sessionToken!;
}

describe("Opener & Reply Notifications", () => {
  let srv: RunningTestServer;

  beforeAll(async () => {
    srv = await startTestServer();
  });

  afterAll(async () => {
    await srv.close();
  });

  it("creates one notification on opener, zero notifications on blocked follow-ups, and one notification on reply", async () => {
    const senderToken = await registerUser(srv.baseUrl, "NotifSender #501");
    const recipientToken = await registerUser(srv.baseUrl, "NotifReceiver #502");

    // 1. Send anonymous opener -> recipient receives 1 opener notification
    const openerRes = await fetch(`${srv.baseUrl}/api/dm`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${senderToken}`,
      },
      body: JSON.stringify({
        from: "NotifSender #501",
        to: "NotifReceiver #502",
        isAnonymous: true,
        text: "Hey! Want to grab coffee?",
      }),
    });
    expect(openerRes.status).toBe(201);

    // 2. Attempt two blocked follow-up messages -> must NOT create extra notifications
    for (const spamText of ["Ping #2", "Ping #3"]) {
      const blockedRes = await fetch(`${srv.baseUrl}/api/dm`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${senderToken}`,
        },
        body: JSON.stringify({
          from: "NotifSender #501",
          to: "NotifReceiver #502",
          isAnonymous: true,
          text: spamText,
        }),
      });
      expect(blockedRes.status).toBe(403);
    }

    // Recipient has strictly 1 notification (for the opener only)
    const recipNotifRes = await fetch(
      `${srv.baseUrl}/api/notifications/${encodeURIComponent("NotifReceiver #502")}`,
      { headers: { Authorization: `Bearer ${recipientToken}` } }
    );
    expect(recipNotifRes.status).toBe(200);
    const recipNotifs = (await recipNotifRes.json()) as {
      notifications: Array<{ id: string; type: string; from: string; preview: string; read: boolean }>;
      unreadCount: number;
    };
    expect(recipNotifs.unreadCount).toBe(1);
    expect(recipNotifs.notifications).toHaveLength(1);
    expect(recipNotifs.notifications[0]).toMatchObject({
      type: "opener",
      from: "NotifSender #501",
      preview: "Hey! Want to grab coffee?",
      read: false,
    });

    // 3. Recipient replies -> original sender receives 1 reply notification
    const replyRes = await fetch(`${srv.baseUrl}/api/dm`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${recipientToken}`,
      },
      body: JSON.stringify({
        from: "NotifReceiver #502",
        to: "NotifSender #501",
        isAnonymous: true,
        text: "Yes! Let's meet at the quad.",
      }),
    });
    expect(replyRes.status).toBe(201);

    const senderNotifRes = await fetch(
      `${srv.baseUrl}/api/notifications/${encodeURIComponent("NotifSender #501")}`,
      { headers: { Authorization: `Bearer ${senderToken}` } }
    );
    expect(senderNotifRes.status).toBe(200);
    const senderNotifs = (await senderNotifRes.json()) as {
      notifications: Array<{ id: string; type: string; from: string; preview: string; read: boolean }>;
      unreadCount: number;
    };
    expect(senderNotifs.unreadCount).toBe(1);
    expect(senderNotifs.notifications).toHaveLength(1);
    expect(senderNotifs.notifications[0]).toMatchObject({
      type: "reply",
      from: "NotifReceiver #502",
      preview: "Yes! Let's meet at the quad.",
      read: false,
    });

    // 4. Marking notifications read clears unreadCount
    const readRes = await fetch(
      `${srv.baseUrl}/api/notifications/${encodeURIComponent("NotifSender #501")}/read`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${senderToken}`,
        },
        body: JSON.stringify({ notificationId: senderNotifs.notifications[0].id }),
      }
    );
    expect(readRes.status).toBe(200);
    const readData = (await readRes.json()) as { unreadCount: number };
    expect(readData.unreadCount).toBe(0);
  });

  it("rejects unauthenticated or cross-user access to notifications", async () => {
    const tokenA = await registerUser(srv.baseUrl, "NotifAuthA #510");
    await registerUser(srv.baseUrl, "NotifAuthB #511");

    const unauth = await fetch(
      `${srv.baseUrl}/api/notifications/${encodeURIComponent("NotifAuthB #511")}`
    );
    expect(unauth.status).toBe(401);

    const crossUser = await fetch(
      `${srv.baseUrl}/api/notifications/${encodeURIComponent("NotifAuthB #511")}`,
      { headers: { Authorization: `Bearer ${tokenA}` } }
    );
    expect(crossUser.status).toBe(403);
  });
});
