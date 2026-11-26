import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestServer, type RunningTestServer } from "./helpers/testServer";

describe("Token & Session Authentication", () => {
  let srv: RunningTestServer;

  beforeAll(async () => {
    srv = await startTestServer();
  });

  afterAll(async () => {
    await srv.close();
  });

  it("supports anonymous ephemeral handle posting without account signup", async () => {
    const res = await fetch(`${srv.baseUrl}/api/lounge-messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        senderAlias: "Ephemeral #404",
        isAnonymous: true,
        text: "Hello from anonymous session",
        latitude: 17.385,
        longitude: 78.4867,
      }),
    });
    expect(res.status).toBe(201);
    const created = (await res.json()) as { senderAlias: string; isAnonymous: boolean };
    expect(created.senderAlias).toBe("Ephemeral #404");
    expect(created.isAnonymous).toBe(true);
  });

  it("rejects unauthenticated requests attempting to overwrite another user's profile/location without a session token", async () => {
    // Initial user registers location
    await fetch(`${srv.baseUrl}/api/update-location`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: "protected_user",
        bio: "Original bio",
        latitude: 17.385,
        longitude: 78.4867,
        radius: 100,
        isVisible: true,
      }),
    });

    // Unauthenticated caller with no Authorization header or session token tries to overwrite
    const hijackRes = await fetch(`${srv.baseUrl}/api/update-location`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: "protected_user",
        bio: "Overwritten without token",
        latitude: 17.385,
        longitude: 78.4867,
        radius: 500,
        isVisible: true,
      }),
    });

    expect([401, 403]).toContain(hijackRes.status);
  });

  it("rejects unauthenticated access to private 1-on-1 direct message threads without a session token", async () => {
    await fetch(`${srv.baseUrl}/api/dm`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        from: "private_alice",
        to: "private_bob",
        isAnonymous: true,
        text: "Private whisper message",
      }),
    });

    // Unauthenticated third party attempts to read private_alice <-> private_bob messages
    const readRes = await fetch(`${srv.baseUrl}/api/dm/private_bob/private_alice`);
    expect([401, 403]).toContain(readRes.status);
  });

  it("rejects forged direct messages sent without a valid sender session token", async () => {
    const forgedRes = await fetch(`${srv.baseUrl}/api/dm`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        from: "private_alice",
        to: "private_bob",
        isAnonymous: false,
        text: "Spoofed message with no auth token",
      }),
    });

    expect([401, 403]).toContain(forgedRes.status);
  });
});
