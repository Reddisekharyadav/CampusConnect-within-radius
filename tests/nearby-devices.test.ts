import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { io as ioClient, type Socket } from "socket.io-client";
import { startTestServer, type RunningTestServer } from "./helpers/testServer";

interface DeviceSelf {
  deviceId: string;
  deviceCode: string;
  deviceType: string;
  platformLabel: string;
  bluetoothReady: boolean;
  bluetoothBeaconLabel?: string;
  roomCode?: string;
  inviteToken: string;
  inviteGreeting: string;
  joinedAt: string;
}

interface DevicePeer {
  deviceId: string;
  deviceCode: string;
  deviceType: string;
  platformLabel: string;
  bluetoothReady: boolean;
  hasBluetoothBeacon: boolean;
  matchReason: string;
  signalBars: 1 | 2 | 3 | 4;
  signalPercent: number;
  proximityTier: string;
  proximityLabel: string;
  approxDistanceLabel: string;
  approxDistanceMeters: number;
  latencyMs?: number;
  joinedAt: string;
}

interface DeviceChatMsg {
  id: string;
  scope: "direct" | "broadcast";
  fromDeviceId: string;
  fromDeviceCode: string;
  toDeviceId: string;
  text: string;
  timestamp: string;
}

function connectDeviceSocket(baseUrl: string, fakeIp: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = ioClient(baseUrl, {
      transports: ["websocket"],
      extraHeaders: {
        "x-forwarded-for": fakeIp,
      },
    });
    const timer = setTimeout(() => {
      socket.disconnect();
      reject(new Error("Timed out connecting device socket"));
    }, 5000);

    socket.on("connect", () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.on("connect_error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function announceDevice(
  socket: Socket,
  payload: Record<string, unknown>
): Promise<{
  ok: boolean;
  self?: DeviceSelf;
  peers?: DevicePeer[];
  joinedPeerId?: string;
  inviteExpired?: boolean;
  error?: string;
}> {
  return new Promise((resolve) => {
    socket.emit("nearby-devices:announce", payload, (resp: {
      ok: boolean;
      self?: DeviceSelf;
      peers?: DevicePeer[];
      joinedPeerId?: string;
      inviteExpired?: boolean;
      error?: string;
    }) => {
      resolve(resp);
    });
  });
}

function sendDeviceChat(
  socket: Socket,
  targetDeviceId: string,
  text: string
): Promise<{ ok: boolean; message?: DeviceChatMsg; error?: string }> {
  return new Promise((resolve) => {
    socket.emit("nearby-devices:chat:send", { targetDeviceId, text }, (resp: {
      ok: boolean;
      message?: DeviceChatMsg;
      error?: string;
    }) => {
      resolve(resp);
    });
  });
}

function waitForEvent<T>(socket: Socket, event: string, timeoutMs = 4000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timed out waiting for socket event ${event}`));
    }, timeoutMs);
    const handler = (payload: T) => {
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(payload);
    };
    socket.on(event, handler);
  });
}

describe("Anonymous Nearby Devices (Same Wi-Fi, Bluetooth Beacon & Ephemeral Chat)", () => {
  let srv: RunningTestServer;

  beforeAll(async () => {
    srv = await startTestServer();
  });

  afterAll(async () => {
    await srv.close();
  });

  it("discovers two anonymous devices on the same Wi-Fi without any username and supports direct + broadcast chat", async () => {
    const wifiIp = "198.51.100.42";
    const devA = await connectDeviceSocket(srv.baseUrl, wifiIp);
    const devB = await connectDeviceSocket(srv.baseUrl, wifiIp);

    try {
      const aPeersPromise = waitForEvent<DevicePeer[]>(devA, "nearby-devices:peers");
      const aAnnounce = await announceDevice(devA, {
        deviceType: "phone",
        platformLabel: "Android · Chrome",
        bluetoothReady: true,
      });

      expect(aAnnounce.ok).toBe(true);
      expect(aAnnounce.self?.deviceCode).toMatch(/^Device #[A-F0-9]{4}$/);
      // Raw IP must never be exposed in payloads
      expect(JSON.stringify(aAnnounce)).not.toContain(wifiIp);

      await aPeersPromise;

      const aUpdatedPeersPromise = waitForEvent<DevicePeer[]>(devA, "nearby-devices:peers");
      const bAnnounce = await announceDevice(devB, {
        deviceType: "laptop",
        platformLabel: "Mac · Chrome",
        bluetoothReady: false,
      });

      expect(bAnnounce.ok).toBe(true);
      expect(bAnnounce.peers?.length).toBe(1);
      expect(bAnnounce.peers?.[0].deviceId).toBe(aAnnounce.self?.deviceId);
      expect(bAnnounce.peers?.[0].matchReason).toBe("same_wifi");

      const aPeersAfterB = await aUpdatedPeersPromise;
      expect(aPeersAfterB.length).toBe(1);
      expect(aPeersAfterB[0].deviceId).toBe(bAnnounce.self?.deviceId);

      // Direct anonymous 1-on-1 message from A -> B
      const bDirectMsgPromise = waitForEvent<DeviceChatMsg>(devB, "nearby-devices:chat:message");
      const directRes = await sendDeviceChat(
        devA,
        bAnnounce.self!.deviceId,
        "Hey from across the library table!"
      );
      expect(directRes.ok).toBe(true);
      const receivedDirect = await bDirectMsgPromise;
      expect(receivedDirect.scope).toBe("direct");
      expect(receivedDirect.fromDeviceId).toBe(aAnnounce.self?.deviceId);
      expect(receivedDirect.text).toBe("Hey from across the library table!");

      // Same-Wi-Fi broadcast message from B -> everyone on Wi-Fi
      const aBroadcastPromise = waitForEvent<DeviceChatMsg>(devA, "nearby-devices:chat:message");
      const broadcastRes = await sendDeviceChat(
        devB,
        "broadcast",
        "Anyone have a USB-C charger?"
      );
      expect(broadcastRes.ok).toBe(true);
      const receivedBroadcast = await aBroadcastPromise;
      expect(receivedBroadcast.scope).toBe("broadcast");
      expect(receivedBroadcast.fromDeviceId).toBe(bAnnounce.self?.deviceId);
      expect(receivedBroadcast.text).toBe("Anyone have a USB-C charger?");
    } finally {
      devA.disconnect();
      devB.disconnect();
    }
  });

  it("isolates devices on different networks and blocks cross-network direct messages", async () => {
    const devWifi1 = await connectDeviceSocket(srv.baseUrl, "203.0.113.10");
    const devWifi2 = await connectDeviceSocket(srv.baseUrl, "203.0.113.99");

    try {
      const a = await announceDevice(devWifi1, {
        deviceType: "phone",
        platformLabel: "iPhone · Safari",
      });
      const b = await announceDevice(devWifi2, {
        deviceType: "desktop",
        platformLabel: "Windows · Edge",
      });

      expect(a.ok).toBe(true);
      expect(b.ok).toBe(true);
      expect(b.peers).toEqual([]);

      // Direct message across unrelated networks must be rejected
      const blocked = await sendDeviceChat(
        devWifi1,
        b.self!.deviceId,
        "Should not reach unrelated network"
      );
      expect(blocked.ok).toBe(false);
    } finally {
      devWifi1.disconnect();
      devWifi2.disconnect();
    }
  });

  it("pairs devices across different networks via shared Bluetooth beacon or shared Nearby Code", async () => {
    const devCellular1 = await connectDeviceSocket(srv.baseUrl, "192.0.2.11");
    const devCellular2 = await connectDeviceSocket(srv.baseUrl, "192.0.2.22");

    try {
      await announceDevice(devCellular1, {
        deviceType: "phone",
        platformLabel: "Android · Chrome",
        bluetoothReady: true,
        bluetoothBeaconName: "JBL Flip 6 Campus",
      });

      const second = await announceDevice(devCellular2, {
        deviceType: "phone",
        platformLabel: "Android · Chrome",
        bluetoothReady: true,
        bluetoothBeaconName: "jbl flip 6 campus",
      });

      expect(second.ok).toBe(true);
      expect(second.peers?.length).toBe(1);
      expect(second.peers?.[0].matchReason).toBe("bluetooth_beacon");

      // Switch both to a custom Nearby Code
      await announceDevice(devCellular1, {
        deviceType: "phone",
        platformLabel: "Android · Chrome",
        roomCode: "LAB-42",
      });
      const codeMatch = await announceDevice(devCellular2, {
        deviceType: "phone",
        platformLabel: "Android · Chrome",
        roomCode: "lab-42",
      });

      expect(codeMatch.ok).toBe(true);
      expect(codeMatch.peers?.length).toBe(1);
      expect(codeMatch.peers?.[0].matchReason).toBe("nearby_code");
    } finally {
      devCellular1.disconnect();
      devCellular2.disconnect();
    }
  });

  it("immediately removes disconnected devices and rotates anonymous device ID on demand", async () => {
    const wifiIp = "198.51.100.77";
    const devA = await connectDeviceSocket(srv.baseUrl, wifiIp);
    const devB = await connectDeviceSocket(srv.baseUrl, wifiIp);

    try {
      const aInitial = await announceDevice(devA, {
        deviceType: "laptop",
        platformLabel: "Linux · Firefox",
      });
      await announceDevice(devB, {
        deviceType: "tablet",
        platformLabel: "iPad · Safari",
      });

      const rotated = await announceDevice(devA, {
        deviceType: "laptop",
        platformLabel: "Linux · Firefox",
        rotateId: true,
      });
      expect(rotated.ok).toBe(true);
      expect(rotated.self?.deviceId).not.toBe(aInitial.self?.deviceId);

      const peersAfterDisconnectPromise = waitForEvent<DevicePeer[]>(
        devA,
        "nearby-devices:peers"
      );
      devB.disconnect();
      const remainingPeers = await peersAfterDisconnectPromise;
      expect(remainingPeers).toEqual([]);
    } finally {
      devA.disconnect();
      devB.disconnect();
    }
  });

  it("pairs two devices across different networks via zero-install ?hi inviteToken, delivers instant greeting, and expires token on disconnect", async () => {
    const host = await connectDeviceSocket(srv.baseUrl, "198.51.100.12");
    const guest = await connectDeviceSocket(srv.baseUrl, "203.0.113.88");
    const lateGuest = await connectDeviceSocket(srv.baseUrl, "203.0.113.89");

    try {
      const hostAnnounce = await announceDevice(host, {
        deviceType: "phone",
        platformLabel: "Android · Chrome",
        inviteGreeting: "Hi! Sitting near the cafe window.",
      });

      expect(hostAnnounce.ok).toBe(true);
      const token = hostAnnounce.self!.inviteToken;
      expect(token.length).toBeGreaterThanOrEqual(8);

      // Host updates greeting before guest scans QR / taps link
      await new Promise<void>((resolve) => {
        host.emit(
          "nearby-devices:update-greeting",
          { greeting: "Hi! Want to chat here with no app?" },
          () => resolve()
        );
      });

      // Guest opens ?hi=<token> on a completely different cellular network
      const guestGreetingPromise = waitForEvent<DeviceChatMsg>(
        guest,
        "nearby-devices:chat:message"
      );
      const guestAnnounce = await announceDevice(guest, {
        deviceType: "phone",
        platformLabel: "iPhone · Safari",
        inviteToken: token,
      });

      expect(guestAnnounce.ok).toBe(true);
      expect(guestAnnounce.joinedPeerId).toBe(hostAnnounce.self!.deviceId);
      expect(guestAnnounce.peers?.length).toBe(1);
      expect(guestAnnounce.peers?.[0].matchReason).toBe("direct_invite");

      const openerMsg = await guestGreetingPromise;
      expect(openerMsg.fromDeviceId).toBe(hostAnnounce.self!.deviceId);
      expect(openerMsg.text).toBe("Hi! Want to chat here with no app?");

      // Guest can reply immediately across networks
      const hostReplyPromise = new Promise<DeviceChatMsg>((resolve, reject) => {
        const timer = setTimeout(() => {
          host.off("nearby-devices:chat:message", onMsg);
          reject(new Error("Timed out waiting for guest reply on host"));
        }, 4000);
        const onMsg = (msg: DeviceChatMsg) => {
          if (msg.fromDeviceId === guestAnnounce.self!.deviceId) {
            clearTimeout(timer);
            host.off("nearby-devices:chat:message", onMsg);
            resolve(msg);
          }
        };
        host.on("nearby-devices:chat:message", onMsg);
      });
      const replyRes = await sendDeviceChat(
        guest,
        hostAnnounce.self!.deviceId,
        "Hey! Got your QR invite!"
      );
      expect(replyRes.ok).toBe(true);
      const receivedReply = await hostReplyPromise;
      expect(receivedReply.text).toBe("Hey! Got your QR invite!");

      // Once host disconnects, the old invite token expires
      host.disconnect();
      await new Promise((r) => setTimeout(r, 80));

      const lateRes = await announceDevice(lateGuest, {
        deviceType: "laptop",
        platformLabel: "Mac · Safari",
        inviteToken: token,
      });
      expect(lateRes.ok).toBe(true);
      expect(lateRes.inviteExpired).toBe(true);
      expect(lateRes.joinedPeerId).toBeUndefined();
    } finally {
      host.disconnect();
      guest.disconnect();
      lateGuest.disconnect();
    }
  });

  it("computes signal bars, responds to ping/telemetry, sorts closest devices first, and never leaks raw coordinates", async () => {
    const wifiIp = "198.51.100.201";
    const viewer = await connectDeviceSocket(srv.baseUrl, wifiIp);
    const farPeer = await connectDeviceSocket(srv.baseUrl, wifiIp);
    const closePeer = await connectDeviceSocket(srv.baseUrl, wifiIp);

    try {
      await announceDevice(viewer, {
        deviceType: "phone",
        platformLabel: "Android · Chrome",
        rttMs: 22,
        latitude: 17.385,
        longitude: 78.4867,
      });

      const farAnnounce = await announceDevice(farPeer, {
        deviceType: "laptop",
        platformLabel: "Windows · Chrome",
        rttMs: 280,
        latitude: 17.3857,
        longitude: 78.4867,
      });

      const closeAnnounce = await announceDevice(closePeer, {
        deviceType: "phone",
        platformLabel: "iPhone · Safari",
        rttMs: 18,
        latitude: 17.38504,
        longitude: 78.4867,
      });

      const pingResp = await new Promise<{ ok: boolean; serverTime: number }>((resolve) => {
        viewer.emit("nearby-devices:ping", (resp: { ok: boolean; serverTime: number }) =>
          resolve(resp)
        );
      });
      expect(pingResp.ok).toBe(true);
      expect(pingResp.serverTime).toBeGreaterThan(0);

      const telemetryResp = await new Promise<{ ok: boolean; peers?: DevicePeer[] }>(
        (resolve) => {
          viewer.emit(
            "nearby-devices:telemetry",
            { rttMs: 15, latitude: 17.385, longitude: 78.4867 },
            (resp: { ok: boolean; peers?: DevicePeer[] }) => resolve(resp)
          );
        }
      );

      expect(telemetryResp.ok).toBe(true);
      expect(telemetryResp.peers?.length).toBe(2);
      // Closest peer (~4m, 4 bars) must be sorted first ahead of far peer (~78m, 2 bars)
      expect(telemetryResp.peers?.[0].deviceId).toBe(closeAnnounce.self!.deviceId);
      expect(telemetryResp.peers?.[0].signalBars).toBe(4);
      expect(telemetryResp.peers?.[1].deviceId).toBe(farAnnounce.self!.deviceId);
      expect(telemetryResp.peers?.[1].signalBars).toBe(2);
      // Coordinates must never be leaked to peers
      expect(JSON.stringify(telemetryResp.peers)).not.toContain("17.385");
      expect(JSON.stringify(telemetryResp.peers)).not.toContain("78.4867");
    } finally {
      viewer.disconnect();
      farPeer.disconnect();
      closePeer.disconnect();
    }
  });
});
