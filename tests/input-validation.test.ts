import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestServer, type RunningTestServer } from "./helpers/testServer";

// Minimal valid 1x1 PNG base64
const TINY_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

describe("Input Validation (Radius, Username, Chat & Media Limits)", () => {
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
    const text = await res.text();
    let data: unknown = text;
    try {
      data = JSON.parse(text);
    } catch {
      // Non-JSON error body (e.g. 413 Payload Too Large)
    }
    return { status: res.status, data };
  }

  it("rejects missing, non-string, or whitespace-only usernames on /api/update-location", async () => {
    const badUsernames = ["", "   ", null, 12345, { $ne: "" }];

    for (const username of badUsernames) {
      const res = await postJson("/api/update-location", {
        username,
        bio: "test",
        latitude: 17.385,
        longitude: 78.4867,
        radius: 100,
        isVisible: true,
      });
      expect(res.status).toBe(400);
    }
  });

  it("clamps out-of-bounds radius values (< 10m or > 500m) to the safe 100m default", async () => {
    const baseLat = 35.0;
    const baseLng = 139.0;
    // ~250m north of base (~0.00225 deg latitude)
    const user250mLat = 35.00225;

    await postJson("/api/update-location", {
      username: "bounds_target",
      bio: "250m away",
      latitude: user250mLat,
      longitude: baseLng,
      radius: 500,
      isVisible: true,
    });

    // Requesting radius 5000m (above max 500m) should fall back to 100m default, excluding 250m target
    const tooLarge = await postJson("/api/nearby", {
      username: "bounds_viewer",
      latitude: baseLat,
      longitude: baseLng,
      radius: 5000,
    });
    expect(tooLarge.status).toBe(200);
    expect(
      (tooLarge.data as Array<{ username: string }>).map((u) => u.username)
    ).not.toContain("bounds_target");

    // Requesting radius 300m (valid within 10..500m) includes the 250m target
    const validMid = await postJson("/api/nearby", {
      username: "bounds_viewer",
      latitude: baseLat,
      longitude: baseLng,
      radius: 300,
    });
    expect(validMid.status).toBe(200);
    expect(
      (validMid.data as Array<{ username: string }>).map((u) => u.username)
    ).toContain("bounds_target");
  });

  it("rejects empty or invalid chat messages across /api/chat, /api/lounge-messages, and /api/dm", async () => {
    const aiEmpty = await postJson("/api/chat", { message: "   " });
    expect(aiEmpty.status).toBe(400);

    const loungeEmpty = await postJson("/api/lounge-messages", {
      senderAlias: "anon_1",
      isAnonymous: true,
      text: "   ",
      latitude: 17.385,
      longitude: 78.4867,
    });
    expect(loungeEmpty.status).toBe(400);

    const dmEmpty = await postJson("/api/dm", {
      from: "anon_1",
      to: "anon_2",
      isAnonymous: true,
      text: "",
    });
    expect(dmEmpty.status).toBe(400);
  });

  it("rejects invalid media kinds and scriptable MIME data URLs (SVG/HTML XSS prevention)", async () => {
    const badKind = await postJson("/api/media", {
      kind: "document",
      author: "tester",
      isAnonymous: true,
      caption: "bad kind",
      spotLabel: "Quad",
      mediaUrl: TINY_PNG_DATA_URL,
      latitude: 17.385,
      longitude: 78.4867,
    });
    expect(badKind.status).toBe(400);

    const svgUpload = await postJson("/api/media", {
      kind: "photo",
      author: "tester",
      isAnonymous: true,
      caption: "svg attempt",
      spotLabel: "Quad",
      mediaUrl: "data:image/svg+xml;base64,PHN2Zy8+",
      latitude: 17.385,
      longitude: 78.4867,
    });
    expect(svgUpload.status).toBe(400);

    const htmlUpload = await postJson("/api/media", {
      kind: "photo",
      author: "tester",
      isAnonymous: true,
      caption: "html attempt",
      spotLabel: "Quad",
      mediaUrl: "data:text/html;base64,PHNjcmlwdD48L3NjcmlwdD4=",
      latitude: 17.385,
      longitude: 78.4867,
    });
    expect(htmlUpload.status).toBe(400);
  });

  it("accepts valid PNG uploads and rejects oversized media data URLs exceeding the 12MB cap", async () => {
    const validUpload = await postJson("/api/media", {
      kind: "photo",
      author: "tester_photo",
      isAnonymous: true,
      caption: "Library snapshot",
      spotLabel: "Central Library",
      mediaUrl: TINY_PNG_DATA_URL,
      mediaMime: "image/png",
      latitude: 17.385,
      longitude: 78.4867,
    });
    expect(validUpload.status).toBe(201);

    // >12MB base64 data URL (under 16MB express body limit so server-side media cap triggers 400)
    const oversizedDataUrl = `data:image/png;base64,${"A".repeat(12 * 1024 * 1024 + 100)}`;
    const oversizedRes = await postJson("/api/media", {
      kind: "photo",
      author: "tester_photo",
      isAnonymous: true,
      caption: "Too big",
      spotLabel: "Central Library",
      mediaUrl: oversizedDataUrl,
      mediaMime: "image/png",
      latitude: 17.385,
      longitude: 78.4867,
    });
    expect([400, 413]).toContain(oversizedRes.status);
  });
});
