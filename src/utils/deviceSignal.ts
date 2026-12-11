import type { DeviceMatchReason, SignalBars, ProximityTier } from "../types";

export interface SignalEstimationInput {
  matchReason: DeviceMatchReason;
  sameWifi: boolean;
  viewerRttMs?: number;
  peerRttMs?: number;
  exactDistanceMeters?: number;
}

export interface DeviceSignalEstimate {
  signalBars: SignalBars;
  signalPercent: number;
  proximityTier: ProximityTier;
  proximityLabel: string;
  approxDistanceLabel: string;
  approxDistanceMeters: number;
  latencyMs?: number;
}

function clampRtt(value: number | undefined): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return undefined;
  }
  return Math.min(5000, Math.max(1, Math.round(value)));
}

function averageLatency(
  viewerRttMs?: number,
  peerRttMs?: number
): number | undefined {
  const a = clampRtt(viewerRttMs);
  const b = clampRtt(peerRttMs);
  if (a !== undefined && b !== undefined) {
    return Math.round((a + b) / 2);
  }
  return a ?? b;
}

export function computeDeviceSignalEstimate(
  input: SignalEstimationInput
): DeviceSignalEstimate {
  const latencyMs = averageLatency(input.viewerRttMs, input.peerRttMs);

  // If both devices have valid live coordinates (e.g. inside CampusRadius Radar),
  // compute signal bars directly from real physical distance without exposing coords.
  if (
    typeof input.exactDistanceMeters === "number" &&
    Number.isFinite(input.exactDistanceMeters) &&
    input.exactDistanceMeters >= 0
  ) {
    const dist = Math.max(1, Math.round(input.exactDistanceMeters));
    if (dist <= 10) {
      return {
        signalBars: 4,
        signalPercent: Math.max(90, 100 - dist),
        proximityTier: "very_close",
        proximityLabel: "Very close",
        approxDistanceLabel: dist < 5 ? "< 5m" : `~${dist}m`,
        approxDistanceMeters: dist,
        ...(latencyMs !== undefined ? { latencyMs } : {}),
      };
    }
    if (dist <= 30) {
      return {
        signalBars: 3,
        signalPercent: Math.max(70, 88 - Math.round((dist - 10) * 0.8)),
        proximityTier: "close",
        proximityLabel: "Close",
        approxDistanceLabel: `~${dist}m`,
        approxDistanceMeters: dist,
        ...(latencyMs !== undefined ? { latencyMs } : {}),
      };
    }
    if (dist <= 100) {
      return {
        signalBars: 2,
        signalPercent: Math.max(45, 68 - Math.round((dist - 30) * 0.3)),
        proximityTier: "nearby",
        proximityLabel: "Nearby",
        approxDistanceLabel: `~${dist}m`,
        approxDistanceMeters: dist,
        ...(latencyMs !== undefined ? { latencyMs } : {}),
      };
    }
    return {
      signalBars: 1,
      signalPercent: 25,
      proximityTier: "in_range",
      proximityLabel: "In range",
      approxDistanceLabel: dist >= 1000 ? `~${(dist / 1000).toFixed(1)}km` : `~${dist}m`,
      approxDistanceMeters: dist,
      ...(latencyMs !== undefined ? { latencyMs } : {}),
    };
  }

  // Combined Same Wi-Fi + Bluetooth Beacon gives highest local proximity confidence
  if (input.matchReason === "wifi_and_bluetooth") {
    return {
      signalBars: 4,
      signalPercent: 98,
      proximityTier: "very_close",
      proximityLabel: "Very close",
      approxDistanceLabel: "< 10m",
      approxDistanceMeters: 6,
      ...(latencyMs !== undefined ? { latencyMs } : {}),
    };
  }

  // Bluetooth beacon match indicates physical short-range proximity (~10-15m)
  if (input.matchReason === "bluetooth_beacon") {
    const strong = latencyMs === undefined || latencyMs <= 120;
    return {
      signalBars: strong ? 4 : 3,
      signalPercent: strong ? 92 : 80,
      proximityTier: strong ? "very_close" : "close",
      proximityLabel: strong ? "Very close" : "Close",
      approxDistanceLabel: strong ? "~8–12m" : "~12–20m",
      approxDistanceMeters: strong ? 10 : 16,
      ...(latencyMs !== undefined ? { latencyMs } : {}),
    };
  }

  // Same Wi-Fi network (or direct invite / nearby code while on the same Wi-Fi router)
  if (input.matchReason === "same_wifi" || input.sameWifi) {
    const rtt = latencyMs ?? 55;
    if (rtt <= 45) {
      return {
        signalBars: 4,
        signalPercent: Math.max(88, 96 - Math.round(rtt / 6)),
        proximityTier: "very_close",
        proximityLabel: "Very close",
        approxDistanceLabel: "~5–15m",
        approxDistanceMeters: 10,
        ...(latencyMs !== undefined ? { latencyMs } : {}),
      };
    }
    if (rtt <= 115) {
      return {
        signalBars: 3,
        signalPercent: Math.max(68, 84 - Math.round((rtt - 45) / 5)),
        proximityTier: "close",
        proximityLabel: "Close",
        approxDistanceLabel: "~15–30m",
        approxDistanceMeters: 22,
        ...(latencyMs !== undefined ? { latencyMs } : {}),
      };
    }
    if (rtt <= 240) {
      return {
        signalBars: 2,
        signalPercent: Math.max(46, 65 - Math.round((rtt - 115) / 7)),
        proximityTier: "nearby",
        proximityLabel: "Nearby",
        approxDistanceLabel: "~30–60m",
        approxDistanceMeters: 45,
        ...(latencyMs !== undefined ? { latencyMs } : {}),
      };
    }
    return {
      signalBars: 1,
      signalPercent: 32,
      proximityTier: "in_range",
      proximityLabel: "In range",
      approxDistanceLabel: "~60m+",
      approxDistanceMeters: 75,
      ...(latencyMs !== undefined ? { latencyMs } : {}),
    };
  }

  // Cross-network pairing via Direct Invite QR/Link or Nearby Code
  const rtt = latencyMs ?? 120;
  if (rtt <= 80) {
    return {
      signalBars: 2,
      signalPercent: 52,
      proximityTier: "nearby",
      proximityLabel: "Nearby",
      approxDistanceLabel: "Same area",
      approxDistanceMeters: 90,
      ...(latencyMs !== undefined ? { latencyMs } : {}),
    };
  }

  return {
    signalBars: 1,
    signalPercent: 28,
    proximityTier: "in_range",
    proximityLabel: "In range",
    approxDistanceLabel: "Different net",
    approxDistanceMeters: 150,
    ...(latencyMs !== undefined ? { latencyMs } : {}),
  };
}
