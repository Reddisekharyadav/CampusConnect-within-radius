import { beforeEach, describe, expect, it } from "vitest";
import { isLocalOnlyMode } from "../src/utils/apiConfig";
import {
  localAddMediaComment,
  localBlockPeer,
  localFetchBlockedUsers,
  localFetchCampusMedia,
  localFetchDirectMessages,
  localFetchDmThreads,
  localFetchLoungeMessages,
  localFetchNearbyUsers,
  localFetchNotifications,
  localMarkNotificationsRead,
  localMarkPresenceOffline,
  localPostDirectMessage,
  localPostLoungeMessage,
  localSendChatMessage,
  localToggleMediaLike,
  localUnblockPeer,
  localUpdateLocation,
  localUploadCampusMedia,
  resetLocalEngineForTests,
} from "../src/services/localEngine";

describe("Local-Only Security Mode (Zero External Server)", () => {
  beforeEach(() => {
    resetLocalEngineForTests();
  });

  it("auto-enables local-only mode for standalone APK/IPA builds without VITE_API_URL and stays off for normal web servers", () => {
    expect(
      isLocalOnlyMode({
        apiUrl: "",
        localOnlyEnv: true,
        currentOrigin: "https://localhost",
        storedLocalOnlyPref: null,
      })
    ).toBe(true);

    expect(
      isLocalOnlyMode({
        apiUrl: "",
        localOnlyEnv: false,
        isCapacitorNative: true,
        currentOrigin: "https://localhost",
        storedLocalOnlyPref: null,
      })
    ).toBe(true);

    expect(
      isLocalOnlyMode({
        apiUrl: "",
        localOnlyEnv: false,
        isCapacitorNative: false,
        currentOrigin: "capacitor://localhost",
        storedLocalOnlyPref: null,
      })
    ).toBe(true);

    // Explicit remote backend URL disables auto local-only inside native shell
    expect(
      isLocalOnlyMode({
        apiUrl: "https://campus.example.com",
        localOnlyEnv: false,
        isCapacitorNative: true,
        currentOrigin: "https://localhost",
        storedLocalOnlyPref: null,
      })
    ).toBe(false);

    // Normal full-stack web hosting stays in live server mode unless local-only is requested
    expect(
      isLocalOnlyMode({
        apiUrl: "",
        localOnlyEnv: false,
        isCapacitorNative: false,
        currentOrigin: "https://campusradius.run.app",
        storedLocalOnlyPref: null,
      })
    ).toBe(false);
  });

  it("enforces mutual radius, live visibility, and blocking strictly on-device", () => {
    localUpdateLocation({
      username: "Alice",
      bio: "CS",
      latitude: 12.9716,
      longitude: 77.5946,
      radius: 200,
      isVisible: true,
      isAnonymous: false,
    });
    localUpdateLocation({
      username: "Bob",
      bio: "Design",
      latitude: 12.9718,
      longitude: 77.5947,
      radius: 200,
      isVisible: true,
      isAnonymous: false,
    });

    const found = localFetchNearbyUsers({
      username: "Alice",
      latitude: 12.9716,
      longitude: 77.5946,
      radius: 200,
    });
    expect(found.map((u) => u.username)).toEqual(["Bob"]);

    // Blocking hides Bob immediately
    localBlockPeer("Alice", "Bob");
    expect(localFetchBlockedUsers("Alice").map((b) => b.username)).toEqual(["Bob"]);
    expect(
      localFetchNearbyUsers({
        username: "Alice",
        latitude: 12.9716,
        longitude: 77.5946,
        radius: 200,
      })
    ).toEqual([]);

    // Unblocking restores visibility; going offline hides immediately
    localUnblockPeer("Alice", "Bob");
    localMarkPresenceOffline("Bob");
    expect(
      localFetchNearbyUsers({
        username: "Alice",
        latitude: 12.9716,
        longitude: 77.5946,
        radius: 200,
      })
    ).toEqual([]);
  });

  it("handles DMs, one-message opener rules, notifications, lounge, media drops, and assistant locally", () => {
    localPostDirectMessage({
      from: "Alice",
      to: "Bob",
      isAnonymous: true,
      text: "Hi near the quad!",
    });

    // Opener lock prevents double-messaging before reply
    expect(() =>
      localPostDirectMessage({
        from: "Alice",
        to: "Bob",
        isAnonymous: true,
        text: "Second message before reply",
      })
    ).toThrow(/wait for their reply/i);

    const bobNotifs = localFetchNotifications("Bob");
    expect(bobNotifs.unreadCount).toBe(1);
    expect(bobNotifs.notifications[0].type).toBe("opener");

    // Bob replies, unlocking chat
    localPostDirectMessage({
      from: "Bob",
      to: "Alice",
      isAnonymous: false,
      text: "Hey! Ready to chat.",
    });
    expect(localFetchDirectMessages("Alice", "Bob")).toHaveLength(2);
    expect(localFetchDmThreads("Alice")[0].status).toBe("unlocked");
    expect(localFetchDmThreads("Alice")[0].canSend).toBe(true);
    expect(localMarkNotificationsRead("Bob").unreadCount).toBe(0);

    // Lounge & campus media work locally
    localPostLoungeMessage({
      senderAlias: "Alice",
      isAnonymous: true,
      text: "Study table free on 2nd floor",
      latitude: 12.9716,
      longitude: 77.5946,
    });
    expect(
      localFetchLoungeMessages({
        latitude: 12.9716,
        longitude: 77.5946,
        radius: 200,
        viewer: "Bob",
      })
    ).toHaveLength(1);

    const drop = localUploadCampusMedia({
      kind: "photo",
      author: "Alice",
      isAnonymous: false,
      caption: "Sunset quad",
      spotLabel: "Main Lawn",
      latitude: 12.9716,
      longitude: 77.5946,
    });
    const liked = localToggleMediaLike(drop.id, "Bob");
    expect(liked.likes).toBe(1);
    const commented = localAddMediaComment(drop.id, {
      author: "Bob",
      isAnonymous: false,
      text: "Awesome shot!",
    });
    expect(commented.comments).toHaveLength(1);
    expect(
      localFetchCampusMedia({
        latitude: 12.9716,
        longitude: 77.5946,
        viewer: "Bob",
      })
    ).toHaveLength(1);

    const chatReply = localSendChatMessage({
      message: "Is this private with no server or api keys?",
      username: "Alice",
      bio: "",
      nearbyUsers: [],
    });
    expect(chatReply.reply.toLowerCase()).toContain("indexeddb");
    expect(chatReply.reply.toLowerCase()).toContain("zero api keys");
  });

  it("persists and rehydrates profiles, lounge messages, direct chats, and media across IndexedDB even when localStorage is empty", async () => {
    const stores = new Map<string, Map<string, unknown>>();

    const makeReq = <T,>(result: T) => {
      const req: { result: T; onsuccess?: () => void; onerror?: () => void } = { result };
      queueMicrotask(() => req.onsuccess?.());
      return req;
    };

    const fakeDb = {
      objectStoreNames: {
        contains: (name: string) => stores.has(name),
      },
      createObjectStore: (name: string) => {
        if (!stores.has(name)) stores.set(name, new Map());
        return {};
      },
      transaction: (names: string | string[]) => {
        const list = Array.isArray(names) ? names : [names];
        const tx: {
          objectStore: (name: string) => {
            put: (record: Record<string, unknown>) => void;
            getAll: () => ReturnType<typeof makeReq>;
            clear: () => void;
          };
          oncomplete?: () => void;
          onerror?: () => void;
          onabort?: () => void;
        } = {
          objectStore: (name: string) => {
            if (!stores.has(name)) stores.set(name, new Map());
            const map = stores.get(name)!;
            return {
              put: (record: Record<string, unknown>) => {
                const key = String(
                  record.usernameKey ??
                    record.ownerKey ??
                    record.recipientKey ??
                    record.id ??
                    record.key ??
                    Math.random()
                );
                map.set(key, structuredClone(record));
              },
              getAll: () => makeReq(Array.from(map.values())),
              clear: () => map.clear(),
            };
          },
        };
        void list;
        queueMicrotask(() => tx.oncomplete?.());
        return tx;
      },
      close: () => {},
    };

    const prevIdb = (globalThis as unknown as { indexedDB?: unknown }).indexedDB;
    (globalThis as unknown as { indexedDB?: unknown }).indexedDB = {
      open: () => {
        const req: {
          result: typeof fakeDb;
          onupgradeneeded?: () => void;
          onsuccess?: () => void;
          onerror?: () => void;
          onblocked?: () => void;
        } = { result: fakeDb };
        queueMicrotask(() => {
          req.onupgradeneeded?.();
          req.onsuccess?.();
        });
        return req;
      },
    };

    try {
      const {
        flushLocalEngineWrites,
        hydrateLocalEngine,
        saveOwnLocalProfile,
      } = await import("../src/services/localEngine");

      saveOwnLocalProfile({
        username: "Priya",
        bio: "Robotics lab",
        activityTags: ["Studying"],
        gender: "female",
        radius: 250,
        isAnonymous: false,
      });
      localUpdateLocation({
        username: "Priya",
        bio: "Robotics lab",
        latitude: 17.385,
        longitude: 78.4867,
        radius: 250,
        isVisible: true,
        isAnonymous: false,
      });
      localPostLoungeMessage({
        senderAlias: "Priya",
        isAnonymous: false,
        text: "Coffee meetup at North Lawn",
        latitude: 17.385,
        longitude: 78.4867,
      });
      localPostDirectMessage({
        from: "Priya",
        to: "Arjun",
        isAnonymous: false,
        text: "Hey Arjun, saved in IndexedDB!",
      });
      localUploadCampusMedia({
        kind: "photo",
        author: "Priya",
        isAnonymous: false,
        caption: "Quad sunset",
        spotLabel: "North Lawn",
        mediaUrl: "data:image/png;base64,iVBORw0KGgo=",
        latitude: 17.385,
        longitude: 78.4867,
      });

      await flushLocalEngineWrites();

      // Re-hydrate directly from IndexedDB into a fresh snapshot
      const hydrated = await hydrateLocalEngine();
      expect(hydrated.ownProfile?.username).toBe("Priya");
      expect(hydrated.users["priya"]?.bio).toBe("Robotics lab");
      expect(hydrated.lounge.some((m) => m.text === "Coffee meetup at North Lawn")).toBe(true);
      expect(hydrated.dms.some((m) => m.text === "Hey Arjun, saved in IndexedDB!")).toBe(true);
      expect(hydrated.media.some((m) => m.caption === "Quad sunset")).toBe(true);
    } finally {
      (globalThis as unknown as { indexedDB?: unknown }).indexedDB = prevIdb;
    }
  });
});
