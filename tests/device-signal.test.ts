import { describe, expect, it } from "vitest";
import { computeDeviceSignalEstimate } from "../src/utils/deviceSignal";

describe("Device Signal Strength & Approximate Distance Estimator", () => {
  it("ranks combined Same Wi-Fi + Bluetooth beacon as 4 bars (< 10m)", () => {
    const est = computeDeviceSignalEstimate({
      matchReason: "wifi_and_bluetooth",
      sameWifi: true,
      viewerRttMs: 20,
      peerRttMs: 25,
    });
    expect(est.signalBars).toBe(4);
    expect(est.proximityTier).toBe("very_close");
    expect(est.approxDistanceLabel).toBe("< 10m");
  });

  it("maps Same Wi-Fi latency tiers from 4 bars down to 1 bar cleanly", () => {
    const strong = computeDeviceSignalEstimate({
      matchReason: "same_wifi",
      sameWifi: true,
      viewerRttMs: 18,
      peerRttMs: 24,
    });
    const medium = computeDeviceSignalEstimate({
      matchReason: "same_wifi",
      sameWifi: true,
      viewerRttMs: 80,
      peerRttMs: 90,
    });
    const weak = computeDeviceSignalEstimate({
      matchReason: "same_wifi",
      sameWifi: true,
      viewerRttMs: 170,
      peerRttMs: 190,
    });
    const distant = computeDeviceSignalEstimate({
      matchReason: "same_wifi",
      sameWifi: true,
      viewerRttMs: 320,
      peerRttMs: 340,
    });

    expect(strong.signalBars).toBe(4);
    expect(medium.signalBars).toBe(3);
    expect(weak.signalBars).toBe(2);
    expect(distant.signalBars).toBe(1);
    expect(strong.signalPercent).toBeGreaterThan(medium.signalPercent);
    expect(medium.signalPercent).toBeGreaterThan(weak.signalPercent);
    expect(weak.signalPercent).toBeGreaterThan(distant.signalPercent);
  });

  it("uses exact meter distance when both devices optionally provide live coordinates", () => {
    const veryClose = computeDeviceSignalEstimate({
      matchReason: "same_wifi",
      sameWifi: true,
      exactDistanceMeters: 4,
    });
    const close = computeDeviceSignalEstimate({
      matchReason: "same_wifi",
      sameWifi: true,
      exactDistanceMeters: 22,
    });
    const nearby = computeDeviceSignalEstimate({
      matchReason: "same_wifi",
      sameWifi: true,
      exactDistanceMeters: 65,
    });

    expect(veryClose.signalBars).toBe(4);
    expect(veryClose.approxDistanceLabel).toBe("< 5m");
    expect(close.signalBars).toBe(3);
    expect(close.approxDistanceLabel).toBe("~22m");
    expect(nearby.signalBars).toBe(2);
    expect(nearby.approxDistanceLabel).toBe("~65m");
  });

  it("assigns lower cross-network tiers for remote direct invites on different networks", () => {
    const remote = computeDeviceSignalEstimate({
      matchReason: "direct_invite",
      sameWifi: false,
      viewerRttMs: 150,
      peerRttMs: 180,
    });
    expect(remote.signalBars).toBe(1);
    expect(remote.approxDistanceLabel).toBe("Different net");
  });
});
