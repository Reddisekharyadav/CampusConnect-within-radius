import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  formatLocalDateKey,
  loadAndRecordDailyStreak,
  recordDailyVisit,
} from "../src/utils/dailyStreak";
import { startTestServer, type RunningTestServer } from "./helpers/testServer";

const TEST_LAT = 13.0827;
const TEST_LNG = 80.2707;

describe("Daily Streak Feature", () => {
  it("starts at 1, does not double-count the same day, increments on consecutive days, and resets after a gap", () => {
    const day1 = new Date(2026, 10, 10, 9, 0, 0);
    const day1Later = new Date(2026, 10, 10, 21, 30, 0);
    const day2 = new Date(2026, 10, 11, 8, 15, 0);
    const day3 = new Date(2026, 10, 12, 18, 0, 0);
    const day6 = new Date(2026, 10, 15, 10, 0, 0);

    const s1 = recordDailyVisit(null, day1);
    expect(s1).toEqual({
      currentStreak: 1,
      longestStreak: 1,
      lastActiveDate: formatLocalDateKey(day1),
    });

    const s1Again = recordDailyVisit(s1, day1Later);
    expect(s1Again.currentStreak).toBe(1);
    expect(s1Again.longestStreak).toBe(1);

    const s2 = recordDailyVisit(s1Again, day2);
    expect(s2.currentStreak).toBe(2);
    expect(s2.longestStreak).toBe(2);

    const s3 = recordDailyVisit(s2, day3);
    expect(s3.currentStreak).toBe(3);
    expect(s3.longestStreak).toBe(3);

    // Backward clock skew preserves current streak
    const skewed = recordDailyVisit(s3, day2);
    expect(skewed.currentStreak).toBe(3);
    expect(skewed.longestStreak).toBe(3);

    // Missing days resets currentStreak to 1 while preserving longestStreak
    const afterGap = recordDailyVisit(s3, day6);
    expect(afterGap.currentStreak).toBe(1);
    expect(afterGap.longestStreak).toBe(3);
    expect(afterGap.lastActiveDate).toBe(formatLocalDateKey(day6));
  });

  it("persists daily streak across visits using storage", () => {
    const backing = new Map<string, string>();
    const mockStorage = {
      getItem: (key: string) => backing.get(key) ?? null,
      setItem: (key: string, value: string) => {
        backing.set(key, value);
      },
    };

    const first = loadAndRecordDailyStreak(mockStorage, new Date(2026, 10, 20, 10, 0, 0));
    expect(first.currentStreak).toBe(1);

    const second = loadAndRecordDailyStreak(mockStorage, new Date(2026, 10, 21, 11, 0, 0));
    expect(second.currentStreak).toBe(2);
    expect(second.longestStreak).toBe(2);
  });

  describe("Server dailyStreak sync & sanitization", () => {
    let srv: RunningTestServer;

    beforeAll(async () => {
      srv = await startTestServer();
    });

    afterAll(async () => {
      await srv.close();
    });

    it("stores sanitized dailyStreak and returns it on nearby user profiles", async () => {
      const reg1 = await fetch(`${srv.baseUrl}/api/update-location`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: "StreakUser #901",
          isAnonymous: true,
          dailyStreak: 9,
          latitude: TEST_LAT,
          longitude: TEST_LNG,
          radius: 300,
          isVisible: true,
        }),
      });
      expect(reg1.status).toBe(200);

      const regBad = await fetch(`${srv.baseUrl}/api/update-location`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: "StreakClamped #902",
          isAnonymous: true,
          dailyStreak: 999999,
          latitude: TEST_LAT,
          longitude: TEST_LNG,
          radius: 300,
          isVisible: true,
        }),
      });
      expect(regBad.status).toBe(200);

      const nearbyRes = await fetch(`${srv.baseUrl}/api/nearby`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: "StreakViewer #903",
          latitude: TEST_LAT,
          longitude: TEST_LNG,
          radius: 300,
        }),
      });
      expect(nearbyRes.status).toBe(200);
      const users = (await nearbyRes.json()) as Array<{
        username: string;
        dailyStreak?: number;
      }>;

      expect(users.find((u) => u.username === "StreakUser #901")?.dailyStreak).toBe(9);
      expect(users.find((u) => u.username === "StreakClamped #902")?.dailyStreak).toBe(3650);
    });
  });
});
