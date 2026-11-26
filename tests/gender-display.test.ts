import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestServer, type RunningTestServer } from "./helpers/testServer";

// Isolated coordinates far from demo campus so test assertions are deterministic
const TEST_LAT = 12.9716;
const TEST_LNG = 77.5946;

async function registerUser(
  baseUrl: string,
  payload: {
    username: string;
    gender?: string;
    isVisible?: boolean;
    token?: string;
  }
): Promise<string> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (payload.token) {
    headers.Authorization = `Bearer ${payload.token}`;
  }
  const res = await fetch(`${baseUrl}/api/update-location`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      username: payload.username,
      isAnonymous: true,
      gender: payload.gender,
      latitude: TEST_LAT,
      longitude: TEST_LNG,
      radius: 200,
      isVisible: payload.isVisible ?? true,
    }),
  });
  expect(res.status).toBe(200);
  const data = (await res.json()) as { sessionToken?: string };
  return data.sessionToken ?? payload.token ?? "";
}

async function queryNearby(baseUrl: string, requester: string) {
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
  return (await res.json()) as Array<{
    username: string;
    gender?: string;
    isAnonymous?: boolean;
  }>;
}

describe("Self-Declared Gender Display for Wave Discovery", () => {
  let srv: RunningTestServer;

  beforeAll(async () => {
    srv = await startTestServer();
  });

  afterAll(async () => {
    await srv.close();
  });

  it("shows self-declared Male and Female labels on nearby users when set", async () => {
    await registerUser(srv.baseUrl, { username: "GenderMale #701", gender: "male" });
    await registerUser(srv.baseUrl, { username: "GenderFemale #702", gender: "female" });
    await registerUser(srv.baseUrl, { username: "GenderViewer #703", gender: "prefer_not_to_say" });

    const nearby = await queryNearby(srv.baseUrl, "GenderViewer #703");
    const maleCard = nearby.find((u) => u.username === "GenderMale #701");
    const femaleCard = nearby.find((u) => u.username === "GenderFemale #702");

    expect(maleCard).toBeDefined();
    expect(maleCard?.gender).toBe("male");
    expect(femaleCard).toBeDefined();
    expect(femaleCard?.gender).toBe("female");
  });

  it("shows nothing when a user picks 'prefer_not_to_say', omits gender, or sends an invalid value", async () => {
    await registerUser(srv.baseUrl, { username: "NoGenderPref #711", gender: "prefer_not_to_say" });
    await registerUser(srv.baseUrl, { username: "NoGenderOmit #712" });
    await registerUser(srv.baseUrl, { username: "InvalidGender #713", gender: "<script>x</script>" });
    await registerUser(srv.baseUrl, { username: "NoGenderViewer #714" });

    const nearby = await queryNearby(srv.baseUrl, "NoGenderViewer #714");

    for (const handle of ["NoGenderPref #711", "NoGenderOmit #712", "InvalidGender #713"]) {
      const card = nearby.find((u) => u.username === handle);
      expect(card).toBeDefined();
      expect(card?.gender).toBeUndefined();
      expect("gender" in (card ?? {})).toBe(false);
    }
  });

  it("carries live gender into the Wave opener response, DM thread summary, and notification", async () => {
    const senderToken = await registerUser(srv.baseUrl, {
      username: "WaveGenderSender #721",
      gender: "male",
    });
    const recipientToken = await registerUser(srv.baseUrl, {
      username: "WaveGenderReceiver #722",
      gender: "female",
    });

    // Send a 1-message Wave opener
    const waveRes = await fetch(`${srv.baseUrl}/api/dm`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${senderToken}`,
      },
      body: JSON.stringify({
        from: "WaveGenderSender #721",
        to: "WaveGenderReceiver #722",
        isAnonymous: true,
        text: "Hi! Coffee at the quad?",
      }),
    });
    expect(waveRes.status).toBe(201);
    const waveMsg = (await waveRes.json()) as {
      fromGender?: string;
      peerGender?: string;
      kind: string;
    };
    expect(waveMsg.kind).toBe("opener");
    expect(waveMsg.fromGender).toBe("male");
    expect(waveMsg.peerGender).toBe("female");

    // Sender's DM thread summary shows peerGender = female
    const senderThreadsRes = await fetch(
      `${srv.baseUrl}/api/dm-threads/${encodeURIComponent("WaveGenderSender #721")}`,
      { headers: { Authorization: `Bearer ${senderToken}` } }
    );
    expect(senderThreadsRes.status).toBe(200);
    const senderThreads = (await senderThreadsRes.json()) as Array<{
      peer: string;
      peerGender?: string;
    }>;
    const threadToReceiver = senderThreads.find((t) => t.peer === "WaveGenderReceiver #722");
    expect(threadToReceiver?.peerGender).toBe("female");

    // Recipient's DM thread summary & notification carry sender's live gender = male
    const recipThreadsRes = await fetch(
      `${srv.baseUrl}/api/dm-threads/${encodeURIComponent("WaveGenderReceiver #722")}`,
      { headers: { Authorization: `Bearer ${recipientToken}` } }
    );
    expect(recipThreadsRes.status).toBe(200);
    const recipThreads = (await recipThreadsRes.json()) as Array<{
      peer: string;
      peerGender?: string;
    }>;
    expect(recipThreads.find((t) => t.peer === "WaveGenderSender #721")?.peerGender).toBe("male");

    const recipNotifRes = await fetch(
      `${srv.baseUrl}/api/notifications/${encodeURIComponent("WaveGenderReceiver #722")}`,
      { headers: { Authorization: `Bearer ${recipientToken}` } }
    );
    expect(recipNotifRes.status).toBe(200);
    const notifData = (await recipNotifRes.json()) as {
      notifications: Array<{ from: string; fromGender?: string }>;
    };
    expect(notifData.notifications[0]?.fromGender).toBe("male");
  });

  it("never exposes gender when a user becomes hidden or goes offline", async () => {
    const senderToken = await registerUser(srv.baseUrl, {
      username: "HideGenderSender #731",
      gender: "male",
    });
    const peerToken = await registerUser(srv.baseUrl, {
      username: "HideGenderPeer #732",
      gender: "female",
    });

    // Establish a Wave thread while both are visible
    const waveRes = await fetch(`${srv.baseUrl}/api/dm`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${senderToken}`,
      },
      body: JSON.stringify({
        from: "HideGenderSender #731",
        to: "HideGenderPeer #732",
        isAnonymous: true,
        text: "Hello!",
      }),
    });
    expect(waveRes.status).toBe(201);

    // 1. Peer hides themselves (isVisible: false)
    await registerUser(srv.baseUrl, {
      username: "HideGenderPeer #732",
      gender: "female",
      isVisible: false,
      token: peerToken,
    });

    // Hidden peer does not appear in nearby and their gender is NOT exposed in DM threads
    const nearbyWhileHidden = await queryNearby(srv.baseUrl, "HideGenderSender #731");
    expect(nearbyWhileHidden.find((u) => u.username === "HideGenderPeer #732")).toBeUndefined();

    const threadsWhileHiddenRes = await fetch(
      `${srv.baseUrl}/api/dm-threads/${encodeURIComponent("HideGenderSender #731")}`,
      { headers: { Authorization: `Bearer ${senderToken}` } }
    );
    const threadsWhileHidden = (await threadsWhileHiddenRes.json()) as Array<{
      peer: string;
      peerGender?: string;
    }>;
    const hiddenThread = threadsWhileHidden.find((t) => t.peer === "HideGenderPeer #732");
    expect(hiddenThread).toBeDefined();
    expect(hiddenThread?.peerGender).toBeUndefined();
    expect("peerGender" in (hiddenThread ?? {})).toBe(false);

    // 2. Peer turns visible again, then goes offline (app closed/backgrounded)
    await registerUser(srv.baseUrl, {
      username: "HideGenderPeer #732",
      gender: "female",
      isVisible: true,
      token: peerToken,
    });
    const offlineRes = await fetch(`${srv.baseUrl}/api/presence/offline`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "HideGenderPeer #732", sessionToken: peerToken }),
    });
    expect(offlineRes.status).toBe(200);

    // Offline peer does not appear in nearby and gender is NOT exposed in DM threads
    const nearbyWhileOffline = await queryNearby(srv.baseUrl, "HideGenderSender #731");
    expect(nearbyWhileOffline.find((u) => u.username === "HideGenderPeer #732")).toBeUndefined();

    const threadsWhileOfflineRes = await fetch(
      `${srv.baseUrl}/api/dm-threads/${encodeURIComponent("HideGenderSender #731")}`,
      { headers: { Authorization: `Bearer ${senderToken}` } }
    );
    const threadsWhileOffline = (await threadsWhileOfflineRes.json()) as Array<{
      peer: string;
      peerGender?: string;
    }>;
    const offlineThread = threadsWhileOffline.find((t) => t.peer === "HideGenderPeer #732");
    expect(offlineThread).toBeDefined();
    expect(offlineThread?.peerGender).toBeUndefined();
    expect("peerGender" in (offlineThread ?? {})).toBe(false);

    // Sender goes offline -> recipient's notification no longer exposes sender's gender
    await fetch(`${srv.baseUrl}/api/presence/offline`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "HideGenderSender #731", sessionToken: senderToken }),
    });
    const notifAfterOfflineRes = await fetch(
      `${srv.baseUrl}/api/notifications/${encodeURIComponent("HideGenderPeer #732")}`,
      { headers: { Authorization: `Bearer ${peerToken}` } }
    );
    const notifAfterOffline = (await notifAfterOfflineRes.json()) as {
      notifications: Array<{ from: string; fromGender?: string }>;
    };
    expect(notifAfterOffline.notifications[0]?.fromGender).toBeUndefined();
    expect("fromGender" in (notifAfterOffline.notifications[0] ?? {})).toBe(false);
  });
});
