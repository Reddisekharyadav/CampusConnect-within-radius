import { useEffect, useState } from "react";
import { isIdbBlobRef, resolveMediaObjectUrl } from "../services/offlineStorage";

/**
 * Lazily resolves an `idb-blob://` reference to a playable browser `blob:` URL.
 * Returns regular `data:`, `https:`, or relative URLs synchronously without flicker.
 */
export function useResolvedMediaUrl(mediaUrl?: string): string | undefined {
  const [resolved, setResolved] = useState<string | undefined>(() =>
    mediaUrl && !isIdbBlobRef(mediaUrl) ? mediaUrl : undefined
  );

  useEffect(() => {
    if (!mediaUrl) {
      setResolved(undefined);
      return;
    }
    if (!isIdbBlobRef(mediaUrl)) {
      setResolved(mediaUrl);
      return;
    }

    let cancelled = false;
    void resolveMediaObjectUrl(mediaUrl).then((url) => {
      if (!cancelled) {
        setResolved(url);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [mediaUrl]);

  return resolved;
}

/**
 * Resolves an array of media URLs (e.g., animated photo-to-reel slides) that may include `idb-blob://` references.
 */
export function useResolvedMediaUrls(urls?: string[]): string[] {
  const key = urls?.join("|") ?? "";
  const [resolved, setResolved] = useState<string[]>(() =>
    (urls ?? []).filter((u) => !isIdbBlobRef(u))
  );

  useEffect(() => {
    if (!urls || urls.length === 0) {
      setResolved([]);
      return;
    }
    if (!urls.some((u) => isIdbBlobRef(u))) {
      setResolved(urls);
      return;
    }

    let cancelled = false;
    void Promise.all(urls.map((u) => resolveMediaObjectUrl(u))).then((results) => {
      if (!cancelled) {
        setResolved(results.filter((u): u is string => Boolean(u)));
      }
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return resolved;
}
