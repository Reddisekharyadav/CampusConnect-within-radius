import type { DailyStreakState } from "../types";

export const DAILY_STREAK_STORAGE_KEY = "campusradius_daily_streak_v1";

export function formatLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseDateKeyToUtcDays(dateKey: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcMs = Date.UTC(year, month - 1, day);
  if (!Number.isFinite(utcMs)) return null;
  return Math.floor(utcMs / 86_400_000);
}

export function recordDailyVisit(
  previous: DailyStreakState | null,
  now: Date = new Date()
): DailyStreakState {
  const todayKey = formatLocalDateKey(now);
  const todayDays = parseDateKeyToUtcDays(todayKey)!;

  if (!previous || !previous.lastActiveDate) {
    return {
      currentStreak: 1,
      longestStreak: 1,
      lastActiveDate: todayKey,
    };
  }

  const prevDays = parseDateKeyToUtcDays(previous.lastActiveDate);
  const prevCurrent = Math.max(1, Math.floor(previous.currentStreak || 1));
  const prevLongest = Math.max(prevCurrent, Math.floor(previous.longestStreak || 1));

  if (prevDays === null) {
    return {
      currentStreak: 1,
      longestStreak: prevLongest,
      lastActiveDate: todayKey,
    };
  }

  const diffDays = todayDays - prevDays;

  // Same calendar day (or backward clock skew): preserve streak without double-counting
  if (diffDays <= 0) {
    return {
      currentStreak: prevCurrent,
      longestStreak: prevLongest,
      lastActiveDate: previous.lastActiveDate,
    };
  }

  // Consecutive next calendar day: increment streak
  if (diffDays === 1) {
    const nextCurrent = prevCurrent + 1;
    return {
      currentStreak: nextCurrent,
      longestStreak: Math.max(prevLongest, nextCurrent),
      lastActiveDate: todayKey,
    };
  }

  // Missed one or more days: start a fresh streak at 1 while preserving best record
  return {
    currentStreak: 1,
    longestStreak: prevLongest,
    lastActiveDate: todayKey,
  };
}

export function loadAndRecordDailyStreak(
  storage?: Pick<Storage, "getItem" | "setItem">,
  now: Date = new Date()
): DailyStreakState {
  const store =
    storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);
  let previous: DailyStreakState | null = null;

  if (store) {
    try {
      const raw = store.getItem(DAILY_STREAK_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<DailyStreakState>;
        if (
          typeof parsed.lastActiveDate === "string" &&
          typeof parsed.currentStreak === "number"
        ) {
          previous = {
            currentStreak: parsed.currentStreak,
            longestStreak:
              typeof parsed.longestStreak === "number"
                ? parsed.longestStreak
                : parsed.currentStreak,
            lastActiveDate: parsed.lastActiveDate,
          };
        }
      }
    } catch {
      previous = null;
    }
  }

  const updated = recordDailyVisit(previous, now);

  if (store) {
    try {
      store.setItem(DAILY_STREAK_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // Ignore storage quota or private browsing errors
    }
  }

  return updated;
}
