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
  expect(typeof data.sessionToken).toBe("string");
  return data.sessionToken!;
}

describe("Anonymous One-Message Opener (Wave) & Unlock on Reply", () => {
  let srv: RunningTestServer;

  beforeAll(async () => {
    srv = await startTestServer();
  });

  afterAll(async () => {
    await srv.close();
  });

  it("allows sending one anonymous opener (wave) and blocks a second message before a reply", async () => {
    const senderToken = await registerUser(srv.baseUrl, "WaveSender #101");
    const recipientToken = await registerUser(srv.baseUrl, "WaveReceiver #202");

    // 1. First message (opener / wave) succeeds
    const openerRes = await fetch(`${srv.baseUrl}/api/dm`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${senderToken}`,
      },
      body: JSON.stringify({
        from: "WaveSender #101",
        to: "WaveReceiver #202",
        isAnonymous: true,
        text: "Hey! Are you studying near the library?",
      }),
    });
    expect(openerRes.status).toBe(201);
    const openerData = (await openerRes.json()) as {
      kind: string;
      threadStatus: string;
      text: string;
    };
    expect(openerData.kind).toBe("opener");
    expect(openerData.threadStatus).toBe("pending_reply");

    // 2. Follow-up message without a reply is blocked (no repeat pings)
    const followUpRes = await fetch(`${srv.baseUrl}/api/dm`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${senderToken}`,
      },
      body: JSON.stringify({
        from: "WaveSender #101",
        to: "WaveReceiver #202",
        isAnonymous: true,
        text: "Hello?? Did you see my message?",
      }),
    });
    expect(followUpRes.status).toBe(403);
    const blockedBody = (await followUpRes.json()) as { code?: string; threadStatus?: string };
    expect(blockedBody.code).toBe("OPENER_PENDING_REPLY");
    expect(blockedBody.threadStatus).toBe("pending_reply");

    // Thread still contains only the single opener
    const threadRes = await fetch(
      `${srv.baseUrl}/api/dm/${encodeURIComponent("WaveSender #101")}/${encodeURIComponent("WaveReceiver #202")}`,
      { headers: { Authorization: `Bearer ${recipientToken}` } }
    );
    expect(threadRes.status).toBe(200);
    expect(threadRes.headers.get("x-thread-status")).toBe("pending_reply");
    const threadMsgs = (await threadRes.json()) as Array<{ text: string }>;
    expect(threadMsgs).toHaveLength(1);
    expect(threadMsgs[0].text).toBe("Hey! Are you studying near the library?");
  });

  it("unlocks free two-way chat as soon as the recipient replies", async () => {
    const aliceToken = await registerUser(srv.baseUrl, "UnlockAlice #301");
    const bobToken = await registerUser(srv.baseUrl, "UnlockBob #302");

    // Alice sends 1 opener
    const openerRes = await fetch(`${srv.baseUrl}/api/dm`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({
        from: "UnlockAlice #301",
        to: "UnlockBob #302",
        isAnonymous: true,
        text: "Coffee break at the quad?",
      }),
    });
    expect(openerRes.status).toBe(201);

    // Bob replies -> unlocks the chat
    const replyRes = await fetch(`${srv.baseUrl}/api/dm`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${bobToken}`,
      },
      body: JSON.stringify({
        from: "UnlockBob #302",
        to: "UnlockAlice #301",
        isAnonymous: true,
        text: "Sure! Meet by the coffee cart in 5.",
      }),
    });
    expect(replyRes.status).toBe(201);
    const replyData = (await replyRes.json()) as { kind: string; threadStatus: string };
    expect(replyData.kind).toBe("reply");
    expect(replyData.threadStatus).toBe("unlocked");

    // Now Alice can send multiple messages freely
    const aliceNext1 = await fetch(`${srv.baseUrl}/api/dm`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({
        from: "UnlockAlice #301",
        to: "UnlockBob #302",
        isAnonymous: true,
        text: "Awesome, heading down now!",
      }),
    });
    expect(aliceNext1.status).toBe(201);

    const aliceNext2 = await fetch(`${srv.baseUrl}/api/dm`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({
        from: "UnlockAlice #301",
        to: "UnlockBob #302",
        isAnonymous: true,
        text: "Wearing a blue hoodie.",
      }),
    });
    expect(aliceNext2.status).toBe(201);

    // And Bob can also send freely
    const bobNext = await fetch(`${srv.baseUrl}/api/dm`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${bobToken}`,
      },
      body: JSON.stringify({
        from: "UnlockBob #302",
        to: "UnlockAlice #301",
        isAnonymous: true,
        text: "See you there!",
      }),
    });
    expect(bobNext.status).toBe(201);

    // Thread now has all 5 messages and status is unlocked
    const threadRes = await fetch(
      `${srv.baseUrl}/api/dm/${encodeURIComponent("UnlockBob #302")}/${encodeURIComponent("UnlockAlice #301")}`,
      { headers: { Authorization: `Bearer ${aliceToken}` } }
    );
    expect(threadRes.status).toBe(200);
    expect(threadRes.headers.get("x-thread-status")).toBe("unlocked");
    const msgs = (await threadRes.json()) as Array<{ text: string }>;
    expect(msgs).toHaveLength(5);
  });

  it("reports accurate bidirectional thread summaries via /api/dm-threads/:me and requires auth", async () => {
    const u1Token = await registerUser(srv.baseUrl, "ThreadUserA #401");
    const u2Token = await registerUser(srv.baseUrl, "ThreadUserB #402");

    // Unauthenticated call rejected
    const unauthRes = await fetch(
      `${srv.baseUrl}/api/dm-threads/${encodeURIComponent("ThreadUserA #401")}`
    );
    expect(unauthRes.status).toBe(401);

    // User A waves at User B
    const waveRes = await fetch(`${srv.baseUrl}/api/dm`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${u1Token}`,
      },
      body: JSON.stringify({
        from: "ThreadUserA #401",
        to: "ThreadUserB #402",
        isAnonymous: true,
        text: "Hi from nearby!",
      }),
    });
    expect(waveRes.status).toBe(201);

    // Sender sees pending_reply & canSend=false
    const senderThreadsRes = await fetch(
      `${srv.baseUrl}/api/dm-threads/${encodeURIComponent("ThreadUserA #401")}`,
      { headers: { Authorization: `Bearer ${u1Token}` } }
    );
    expect(senderThreadsRes.status).toBe(200);
    const senderThreads = (await senderThreadsRes.json()) as Array<{
      peer: string;
      status: string;
      isIncomingOpener: boolean;
      canSend: boolean;
    }>;
    expect(senderThreads).toHaveLength(1);
    expect(senderThreads[0]).toMatchObject({
      peer: "ThreadUserB #402",
      status: "pending_reply",
      isIncomingOpener: false,
      canSend: false,
    });

    // Recipient sees incoming opener & canSend=true
    const receiverThreadsRes = await fetch(
      `${srv.baseUrl}/api/dm-threads/${encodeURIComponent("ThreadUserB #402")}`,
      { headers: { Authorization: `Bearer ${u2Token}` } }
    );
    expect(receiverThreadsRes.status).toBe(200);
    const receiverThreads = (await receiverThreadsRes.json()) as Array<{
      peer: string;
      status: string;
      isIncomingOpener: boolean;
      canSend: boolean;
    }>;
    expect(receiverThreads).toHaveLength(1);
    expect(receiverThreads[0]).toMatchObject({
      peer: "ThreadUserA #401",
      status: "pending_reply",
      isIncomingOpener: true,
      canSend: true,
    });
  });
});
