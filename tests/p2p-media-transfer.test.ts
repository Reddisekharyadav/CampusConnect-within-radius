import { beforeEach, describe, expect, it } from "vitest";
import {
  getMediaBlob,
  isIdbBlobRef,
  resolveMediaObjectUrl,
  saveMediaBlob,
} from "../src/services/offlineStorage";
import {
  localFetchCampusMedia,
  localImportCampusMedia,
  localUploadCampusMedia,
  resetLocalEngineForTests,
} from "../src/services/localEngine";
import {
  decodeSignalPacket,
  encodeSignalPacket,
  packCampusDropBlob,
  unpackCampusDropBuffer,
} from "../src/services/p2pMediaTransfer";

describe("Zero-Server Local Media Binary Storage & P2P Transfer", () => {
  beforeEach(() => {
    resetLocalEngineForTests();
  });

  it("stores raw binary video Blobs in media blob storage without Base64 bloat and resolves them", async () => {
    const fakeMp4Bytes = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]);
    const videoBlob = new Blob([fakeMp4Bytes], { type: "video/mp4" });

    const blobRef = await saveMediaBlob(videoBlob);
    expect(isIdbBlobRef(blobRef)).toBe(true);

    const loaded = await getMediaBlob(blobRef);
    expect(loaded).not.toBeNull();
    expect(loaded?.size).toBe(fakeMp4Bytes.byteLength);
    expect(loaded?.type).toBe("video/mp4");

    const objectUrl = await resolveMediaObjectUrl(blobRef);
    expect(typeof objectUrl).toBe("string");
    expect(objectUrl?.length).toBeGreaterThan(0);
  });

  it("packs and unpacks a binary .crdrop video reel and imports it cleanly on a second device", async () => {
    const videoBytes = new Uint8Array([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
    const videoRef = await saveMediaBlob(new Blob([videoBytes], { type: "video/mp4" }));

    const senderItem = localUploadCampusMedia({
      kind: "reel",
      author: "Aarav_ECE",
      isAnonymous: false,
      caption: "Acoustic jam near amphitheatre",
      spotLabel: "Amphitheatre Steps",
      mediaUrl: videoRef,
      mediaMime: "video/mp4",
      reelFilter: "golden",
      soundMood: "Sunset Strings",
      latitude: 17.385,
      longitude: 78.4867,
    });

    // Pack on Phone A
    const packed = await packCampusDropBlob(senderItem);
    expect(packed.fileName).toMatch(/\.crdrop$/);
    expect(packed.byteLength).toBeGreaterThan(videoBytes.byteLength);

    // Transfer raw binary buffer to Phone B (reset simulates separate device)
    const transferBuffer = await packed.blob.arrayBuffer();
    resetLocalEngineForTests();

    const unpacked = unpackCampusDropBuffer(transferBuffer);
    expect(unpacked.kind).toBe("reel");
    expect(unpacked.author).toBe("Aarav_ECE");
    expect(unpacked.spotLabel).toBe("Amphitheatre Steps");
    expect(unpacked.reelFilter).toBe("golden");
    expect(unpacked.primaryBlob?.type).toBe("video/mp4");
    expect(unpacked.primaryBlob?.size).toBe(videoBytes.byteLength);

    const importedBytes = new Uint8Array(await unpacked.primaryBlob!.arrayBuffer());
    expect(Array.from(importedBytes)).toEqual(Array.from(videoBytes));

    // Import into Phone B's local feed (even from different coordinates)
    const importedItem = await localImportCampusMedia(unpacked, {
      latitude: 12.9716,
      longitude: 77.5946,
    });
    expect(isIdbBlobRef(importedItem.mediaUrl)).toBe(true);

    const feed = localFetchCampusMedia({
      kind: "reel",
      latitude: 12.9716,
      longitude: 77.5946,
    });
    expect(feed).toHaveLength(1);
    expect(feed[0].spotLabel).toBe("Amphitheatre Steps");
    expect(feed[0].mediaMime).toBe("video/mp4");
  });

  it("packs and unpacks multi-photo slideshow reels and rejects corrupted packages", async () => {
    const slide1 = await saveMediaBlob(new Blob([new Uint8Array([1, 2, 3, 4])], { type: "image/jpeg" }));
    const slide2 = await saveMediaBlob(new Blob([new Uint8Array([5, 6, 7, 8, 9])], { type: "image/jpeg" }));

    const item = localUploadCampusMedia({
      kind: "reel",
      author: "CampusGhost #118",
      isAnonymous: true,
      caption: "Hackathon snapshots",
      spotLabel: "Innovation Lab",
      slideUrls: [slide1, slide2],
      mediaMime: "image/jpeg",
      reelFilter: "film",
      latitude: 17.385,
      longitude: 78.4867,
    });

    const packed = await packCampusDropBlob(item);
    const unpacked = unpackCampusDropBuffer(await packed.blob.arrayBuffer());
    expect(unpacked.slideBlobs).toHaveLength(2);
    expect(unpacked.slideBlobs[0].size).toBe(4);
    expect(unpacked.slideBlobs[1].size).toBe(5);

    // Invalid file bytes should be rejected cleanly
    const badBytes = new TextEncoder().encode("NOT_A_CRDROP_FILE");
    const badBuffer = new ArrayBuffer(badBytes.byteLength);
    new Uint8Array(badBuffer).set(badBytes);
    expect(() => unpackCampusDropBuffer(badBuffer)).toThrow(/not a valid CampusRadius/i);
  });

  it("encodes and decodes compact serverless WebRTC pairing codes", async () => {
    const sampleOffer: RTCSessionDescriptionInit = {
      type: "offer",
      sdp: "v=0\r\no=- 12345 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=candidate:1 1 udp 2122260223 192.168.1.42 54321 typ host\r\n",
    };

    const token = await encodeSignalPacket(sampleOffer);
    expect(token.startsWith("CRZ:") || token.startsWith("CR1:")).toBe(true);

    const decoded = await decodeSignalPacket(token);
    expect(decoded.type).toBe("offer");
    expect(decoded.sdp).toBe(sampleOffer.sdp);

    await expect(decodeSignalPacket("INVALID_TOKEN")).rejects.toThrow(/Invalid pairing code/i);
  });
});
