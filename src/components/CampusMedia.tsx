import { useEffect, useRef, useState } from "react";
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Download,
  Film,
  Heart,
  MapPin,
  MessageSquare,
  Pause,
  Play,
  Plus,
  Send,
  Share2,
  Shield,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { CampusMediaItem, Coordinates, MediaKind, ReelFilter } from "../types";
import { isLocalOnlyMode } from "../utils/apiConfig";
import { dataUrlToBlob, saveMediaBlob } from "../services/offlineStorage";
import { useResolvedMediaUrl, useResolvedMediaUrls } from "../hooks/useResolvedMedia";

const FILTER_CLASSES: Record<ReelFilter, string> = {
  natural: "",
  golden: "sepia-[0.22] saturate-[1.25] contrast-[1.04] brightness-[1.03]",
  film: "contrast-[1.12] saturate-[0.88] hue-rotate-[-6deg]",
  noir: "grayscale contrast-[1.2]",
};

function EditorialArtwork({
  preset,
  spotLabel,
  aspect,
}: Readonly<{
  preset: NonNullable<CampusMediaItem["visualPreset"]>;
  spotLabel: string;
  aspect: "photo" | "reel";
}>) {
  const palettes: Record<
    NonNullable<CampusMediaItem["visualPreset"]>,
    { bg: string; accent: string; sub: string; horizon: string }
  > = {
    library: {
      bg: "from-amber-900 via-stone-800 to-slate-900",
      accent: "#f59e0b",
      sub: "#fde68a",
      horizon: "Study Desk · 3rd Floor",
    },
    quad: {
      bg: "from-sky-900 via-teal-800 to-emerald-950",
      accent: "#38bdf8",
      sub: "#a7f3d0",
      horizon: "Golden Hour Lawn",
    },
    amphitheatre: {
      bg: "from-orange-900 via-rose-900 to-slate-950",
      accent: "#fb923c",
      sub: "#fed7aa",
      horizon: "Acoustic Steps",
    },
    hackathon: {
      bg: "from-slate-900 via-indigo-950 to-blue-950",
      accent: "#60a5fa",
      sub: "#bfdbfe",
      horizon: "Late-Night Prototype Sprint",
    },
    walkway: {
      bg: "from-emerald-950 via-slate-800 to-stone-900",
      accent: "#34d399",
      sub: "#d1fae5",
      horizon: "East Oak Path",
    },
  };

  const p = palettes[preset];

  return (
    <div
      className={`relative w-full overflow-hidden bg-gradient-to-br ${p.bg} ${
        aspect === "reel" ? "h-full" : "aspect-[4/3]"
      }`}
    >
      <svg
        viewBox="0 0 400 500"
        preserveAspectRatio="xMidYMid slice"
        className="w-full h-full opacity-80"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id={`glow-${preset}`} cx="72%" cy="24%" r="60%">
            <stop offset="0%" stopColor={p.accent} stopOpacity="0.55" />
            <stop offset="100%" stopColor={p.accent} stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="400" height="500" fill={`url(#glow-${preset})`} />
        <circle cx="290" cy="120" r="68" fill={p.sub} fillOpacity="0.16" />
        <path
          d="M0 360 Q110 305 215 348 T400 330 L400 500 L0 500 Z"
          fill="#0f172a"
          fillOpacity="0.45"
        />
        <path
          d="M0 415 Q160 375 300 405 T400 392 L400 500 L0 500 Z"
          fill="#020617"
          fillOpacity="0.65"
        />
        <line
          x1="36"
          y1="250"
          x2="364"
          y2="250"
          stroke={p.sub}
          strokeOpacity="0.15"
          strokeWidth="1"
        />
      </svg>
      <div className="absolute top-4 left-4 right-4 flex items-center justify-between text-xs text-white/80">
        <span className="font-medium tracking-tight">{spotLabel}</span>
        <span className="text-white/60">{p.horizon}</span>
      </div>
    </div>
  );
}

async function fileToCompressedImage(file: File, maxDim = 1280): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image"));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.84));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

async function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(file);
  });
}

function ResolvedPhotoImage({
  mediaUrl,
  alt,
  className,
}: Readonly<{
  mediaUrl?: string;
  alt: string;
  className: string;
}>) {
  const resolved = useResolvedMediaUrl(mediaUrl);
  if (!resolved) {
    return (
      <div
        className={`${className} flex items-center justify-center text-xs text-slate-400 dark:text-slate-500`}
      >
        Loading photo…
      </div>
    );
  }
  return <img src={resolved} alt={alt} referrerPolicy="no-referrer" className={className} />;
}

// ─── Photo & Reel Upload Modal ─────────────────────────────────────────────
interface CreateMediaModalProps {
  initialKind: MediaKind;
  coords: Coordinates;
  myHandle: string;
  defaultAnonymous: boolean;
  onClose: () => void;
  onPublish: (payload: {
    kind: MediaKind;
    author: string;
    isAnonymous: boolean;
    caption: string;
    spotLabel: string;
    mediaUrl?: string;
    mediaMime?: string;
    slideUrls?: string[];
    reelFilter?: ReelFilter;
    soundMood?: string;
    latitude: number;
    longitude: number;
  }) => Promise<void>;
}

export function CreateMediaModal({
  initialKind,
  coords,
  myHandle,
  defaultAnonymous,
  onClose,
  onPublish,
}: Readonly<CreateMediaModalProps>) {
  const [kind, setKind] = useState<MediaKind>(initialKind);
  const [caption, setCaption] = useState("");
  const [spotLabel, setSpotLabel] = useState("Main Campus Quad");
  const [postAnon, setPostAnon] = useState(defaultAnonymous);
  const [reelFilter, setReelFilter] = useState<ReelFilter>("natural");
  const [soundMood, setSoundMood] = useState("Campus Ambient");
  const [mediaUrl, setMediaUrl] = useState<string | undefined>(undefined);
  const [mediaMime, setMediaMime] = useState<string | undefined>(undefined);
  const [slideUrls, setSlideUrls] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const previewMediaUrl = useResolvedMediaUrl(mediaUrl);
  const previewSlideUrls = useResolvedMediaUrls(slideUrls);

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (files.length === 0) return;
    setError("");
    const useLocalBinaryStore = isLocalOnlyMode() || navigator.onLine === false;

    try {
      if (kind === "photo") {
        const file = files[0];
        if (!file.type.startsWith("image/")) {
          setError("Please select an image file (JPG, PNG, WebP, GIF).");
          return;
        }
        const compressedDataUrl = await fileToCompressedImage(file);
        if (useLocalBinaryStore) {
          const blob = dataUrlToBlob(compressedDataUrl) ?? file;
          const blobRef = await saveMediaBlob(blob);
          setMediaUrl(blobRef);
        } else {
          setMediaUrl(compressedDataUrl);
        }
        setMediaMime("image/jpeg");
        setSlideUrls([]);
      } else {
        const first = files[0];
        if (first.type.startsWith("video/")) {
          const maxVideoBytes = useLocalBinaryStore ? 35 * 1024 * 1024 : 9 * 1024 * 1024;
          if (first.size > maxVideoBytes) {
            setError(
              useLocalBinaryStore
                ? "Video clips must be under 35 MB for smooth offline storage and peer transfer."
                : "Video clips must be under 9 MB for instant campus sharing."
            );
            return;
          }
          if (useLocalBinaryStore) {
            const blobRef = await saveMediaBlob(first);
            setMediaUrl(blobRef);
          } else {
            const dataUrl = await fileToDataUrl(first);
            setMediaUrl(dataUrl);
          }
          setMediaMime(first.type);
          setSlideUrls([]);
        } else {
          // Photo-to-Reel slideshow mode (1-4 photos)
          const imageFiles = files.filter((f) => f.type.startsWith("image/")).slice(0, 4);
          if (imageFiles.length === 0) {
            setError("Select an MP4/WebM video clip or 1–4 photos to build a reel.");
            return;
          }
          const slidesDataUrls = await Promise.all(
            imageFiles.map((f) => fileToCompressedImage(f, 1080))
          );
          if (useLocalBinaryStore) {
            const slideRefs = await Promise.all(
              slidesDataUrls.map((url, idx) => saveMediaBlob(dataUrlToBlob(url) ?? imageFiles[idx]))
            );
            setSlideUrls(slideRefs);
          } else {
            setSlideUrls(slidesDataUrls);
          }
          setMediaUrl(undefined);
          setMediaMime("image/jpeg");
        }
      }
    } catch {
      setError("Could not load selected media. Please try another file.");
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!mediaUrl && slideUrls.length === 0) {
      setError(
        kind === "photo"
          ? "Please upload a photo first."
          : "Upload a short video clip or 1–4 photos to create a reel."
      );
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      await onPublish({
        kind,
        author: postAnon ? `Anonymous #${Math.floor(100 + Math.random() * 899)}` : myHandle,
        isAnonymous: postAnon,
        caption: caption.trim(),
        spotLabel: spotLabel.trim() || "Nearby Campus",
        mediaUrl,
        mediaMime,
        slideUrls: slideUrls.length > 0 ? slideUrls : undefined,
        reelFilter: kind === "reel" ? reelFilter : undefined,
        soundMood: kind === "reel" ? soundMood : undefined,
        latitude: coords.latitude,
        longitude: coords.longitude,
      });
      onClose();
    } catch {
      setError("Upload failed. Check file size and try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 dark:bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Create campus photo or reel"
    >
      <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 max-h-[92vh] overflow-y-auto shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {kind === "photo" ? "Upload Campus Photo" : "Create Campus Reel"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => {
                setKind("photo");
                setMediaUrl(undefined);
                setSlideUrls([]);
                setError("");
              }}
              className={`min-h-[40px] rounded-lg text-sm font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                kind === "photo"
                  ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              }`}
            >
              <Camera size={15} aria-hidden="true" />
              Photo
            </button>
            <button
              type="button"
              onClick={() => {
                setKind("reel");
                setMediaUrl(undefined);
                setSlideUrls([]);
                setError("");
              }}
              className={`min-h-[40px] rounded-lg text-sm font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                kind === "reel"
                  ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              }`}
            >
              <Film size={15} aria-hidden="true" />
              Reel
            </button>
          </div>

          {/* File picker */}
          <label className="block rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-700 hover:border-blue-400 dark:hover:border-blue-500 bg-slate-50 dark:bg-slate-800/60 p-5 text-center cursor-pointer transition-colors">
            <input
              type="file"
              accept={kind === "photo" ? "image/*" : "video/mp4,video/webm,video/quicktime,image/*"}
              multiple={kind === "reel"}
              onChange={handleFileChange}
              className="hidden"
            />
            {previewMediaUrl && mediaMime?.startsWith("video/") ? (
              <video
                src={previewMediaUrl}
                controls
                muted
                className="mx-auto max-h-56 rounded-xl bg-black"
              />
            ) : previewMediaUrl ? (
              <img
                src={previewMediaUrl}
                alt="Upload preview"
                className={`mx-auto max-h-56 rounded-xl object-cover ${
                  kind === "reel" ? FILTER_CLASSES[reelFilter] : ""
                }`}
              />
            ) : previewSlideUrls.length > 0 ? (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  {previewSlideUrls.map((url, idx) => (
                    <img
                      key={idx}
                      src={url}
                      alt={`Reel slide ${idx + 1}`}
                      className={`h-28 w-full rounded-xl object-cover ${FILTER_CLASSES[reelFilter]}`}
                    />
                  ))}
                </div>
                <p className="text-xs text-blue-700 dark:text-blue-400 font-medium">
                  {previewSlideUrls.length} photo{previewSlideUrls.length > 1 ? "s" : ""} ready for animated reel
                </p>
              </div>
            ) : (
              <div className="py-4">
                {kind === "photo" ? (
                  <Camera
                    size={28}
                    className="mx-auto text-slate-400 dark:text-slate-500 mb-2"
                    aria-hidden="true"
                  />
                ) : (
                  <Film
                    size={28}
                    className="mx-auto text-slate-400 dark:text-slate-500 mb-2"
                    aria-hidden="true"
                  />
                )}
                <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                  {kind === "photo"
                    ? "Tap to choose a photo from your device"
                    : "Upload an MP4/WebM clip (up to 35 MB offline) or 1–4 photos"}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Saved directly in IndexedDB · Share phone-to-phone via Quick Share, AirDrop, or Wi-Fi Beam
                </p>
              </div>
            )}
          </label>

          {kind === "reel" ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  Visual Look
                </label>
                <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                  {(["natural", "golden", "film", "noir"] as ReelFilter[]).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setReelFilter(f)}
                      className={`py-1.5 text-xs font-medium rounded-lg capitalize cursor-pointer ${
                        reelFilter === f
                          ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs"
                          : "text-slate-600 dark:text-slate-400"
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label
                  htmlFor="sound-mood"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
                >
                  Soundtrack / Vibe
                </label>
                <input
                  id="sound-mood"
                  type="text"
                  value={soundMood}
                  onChange={(e) => setSoundMood(e.target.value)}
                  placeholder="Acoustic Sunset · Lo-Fi"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>
          ) : null}

          <div>
            <label
              htmlFor="spot-label"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
            >
              Campus Spot
            </label>
            <input
              id="spot-label"
              type="text"
              value={spotLabel}
              onChange={(e) => setSpotLabel(e.target.value)}
              placeholder="e.g., Central Library, Amphitheatre, Coffee Cart"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="media-caption"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
            >
              Caption
            </label>
            <textarea
              id="media-caption"
              rows={2}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="What's happening around here?"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-blue-600 focus:outline-none resize-none"
            />
          </div>

          <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3.5 py-2.5 cursor-pointer">
            <span className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200 font-medium">
              <Shield size={16} className="text-blue-600 dark:text-blue-400" aria-hidden="true" />
              Post anonymously (hide my ID)
            </span>
            <input
              type="checkbox"
              checked={postAnon}
              onChange={(e) => setPostAnon(e.target.checked)}
              className="h-4 w-4 accent-blue-600"
            />
          </label>

          {error ? <p className="text-xs text-red-600 dark:text-red-400">{error}</p> : null}

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[46px] rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 transition-colors cursor-pointer"
          >
            {submitting
              ? "Publishing…"
              : kind === "photo"
                ? "Share Photo Nearby"
                : "Publish Campus Reel"}
          </button>
        </form>
      </div>
    </div>
  );
}

// ─── Campus Photos Feed ────────────────────────────────────────────────────
interface PhotoFeedProps {
  photos: CampusMediaItem[];
  onOpenCreate: () => void;
  onOpenReceive?: () => void;
  onShareMedia?: (item: CampusMediaItem) => void;
  onToggleLike: (id: string) => void;
  onAddComment: (id: string, text: string) => Promise<void>;
}

export function CampusPhotoFeed({
  photos,
  onOpenCreate,
  onOpenReceive,
  onShareMedia,
  onToggleLike,
  onAddComment,
}: Readonly<PhotoFeedProps>) {
  const [openCommentsId, setOpenCommentsId] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState("");
  const [commentBusy, setCommentBusy] = useState(false);

  const submitComment = async (id: string) => {
    const clean = commentDraft.trim();
    if (!clean || commentBusy) return;
    setCommentBusy(true);
    try {
      await onAddComment(id, clean);
      setCommentDraft("");
    } finally {
      setCommentBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Campus Moments
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Local photos saved in IndexedDB — transfer phone-to-phone with zero server.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {onOpenReceive ? (
            <button
              type="button"
              onClick={onOpenReceive}
              className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-sm font-semibold hover:bg-slate-50 dark:hover:bg-slate-700 inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download size={15} aria-hidden="true" />
              Receive
            </button>
          ) : null}
          <button
            type="button"
            onClick={onOpenCreate}
            className="min-h-[44px] px-4 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus size={16} aria-hidden="true" />
            Upload Photo
          </button>
        </div>
      </div>

      {photos.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center">
          <Camera
            size={32}
            className="mx-auto text-slate-300 dark:text-slate-600 mb-3"
            aria-hidden="true"
          />
          <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
            No campus photos yet
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Be the first to share a snapshot from your spot.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {photos.map((photo) => {
            const commentsOpen = openCommentsId === photo.id;
            return (
              <article
                key={photo.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col"
              >
                <div className="px-4 py-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {photo.author}
                    </p>
                    <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      <MapPin
                        size={12}
                        className="text-blue-600 dark:text-blue-400 shrink-0"
                        aria-hidden="true"
                      />
                      <span className="truncate">{photo.spotLabel}</span>
                      {photo.distance !== undefined ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{photo.distance}m</span>
                        </>
                      ) : null}
                    </div>
                  </div>
                  <span className="text-xs text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0">
                    {photo.isAnonymous ? "Anonymous" : "Student"}
                  </span>
                </div>

                {photo.mediaUrl ? (
                  <ResolvedPhotoImage
                    mediaUrl={photo.mediaUrl}
                    alt={photo.caption || photo.spotLabel}
                    className="w-full aspect-[4/3] object-cover bg-slate-100 dark:bg-slate-800"
                  />
                ) : (
                  <EditorialArtwork
                    preset={photo.visualPreset || "library"}
                    spotLabel={photo.spotLabel}
                    aspect="photo"
                  />
                )}

                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  {photo.caption ? (
                    <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                      {photo.caption}
                    </p>
                  ) : null}

                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => onToggleLike(photo.id)}
                        className={`min-h-[36px] px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          photo.likedByMe
                            ? "text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/60"
                            : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                        }`}
                      >
                        <Heart
                          size={15}
                          fill={photo.likedByMe ? "currentColor" : "none"}
                          aria-hidden="true"
                        />
                        <span className="tabular-nums">{photo.likes}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setOpenCommentsId((cur) => (cur === photo.id ? null : photo.id))
                        }
                        className="min-h-[36px] px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                      >
                        <MessageSquare size={15} aria-hidden="true" />
                        <span className="tabular-nums">{photo.comments.length}</span>
                      </button>
                    </div>

                    {onShareMedia ? (
                      <button
                        type="button"
                        onClick={() => onShareMedia(photo)}
                        className="min-h-[36px] px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Share2 size={14} aria-hidden="true" />
                        Beam / Share
                      </button>
                    ) : null}
                  </div>

                  {commentsOpen ? (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                      {photo.comments.length > 0 ? (
                        <ul className="space-y-1.5">
                          {photo.comments.map((c) => (
                            <li
                              key={c.id}
                              className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed"
                            >
                              <strong className="text-slate-900 dark:text-slate-100">
                                {c.author}
                              </strong>{" "}
                              <span>{c.text}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-slate-400 dark:text-slate-500">
                          No replies yet.
                        </p>
                      )}
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={commentDraft}
                          onChange={(e) => setCommentDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              submitComment(photo.id);
                            }
                          }}
                          placeholder="Add an anonymous reply…"
                          className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-blue-600 focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={commentBusy || !commentDraft.trim()}
                          onClick={() => submitComment(photo.id)}
                          className="p-2 rounded-lg bg-blue-600 text-white disabled:opacity-50 cursor-pointer"
                          aria-label="Post reply"
                        >
                          <Send size={13} />
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ─── Vertical Campus Reels Player ──────────────────────────────────────────
interface ReelsFeedProps {
  reels: CampusMediaItem[];
  initialSelectedId?: string | null;
  onOpenCreate: () => void;
  onOpenReceive?: () => void;
  onShareMedia?: (item: CampusMediaItem) => void;
  onToggleLike: (id: string) => void;
  onAddComment: (id: string, text: string) => Promise<void>;
}

export function CampusReelsFeed({
  reels,
  initialSelectedId,
  onOpenCreate,
  onOpenReceive,
  onShareMedia,
  onToggleLike,
  onAddComment,
}: Readonly<ReelsFeedProps>) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(true);
  const [slideIdx, setSlideIdx] = useState(0);
  const [commentDraft, setCommentDraft] = useState("");
  const [commentBusy, setCommentBusy] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (!initialSelectedId) return;
    const found = reels.findIndex((r) => r.id === initialSelectedId);
    if (found >= 0) setActiveIndex(found);
  }, [initialSelectedId, reels]);

  const currentReel = reels[Math.min(activeIndex, Math.max(0, reels.length - 1))];
  const resolvedReelMediaUrl = useResolvedMediaUrl(currentReel?.mediaUrl);
  const resolvedReelSlides = useResolvedMediaUrls(currentReel?.slideUrls);

  // Cycle photo-to-reel slides smoothly while playing
  useEffect(() => {
    setSlideIdx(0);
    if (resolvedReelSlides.length <= 1 || !isPlaying) return;
    const timer = window.setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % (resolvedReelSlides.length || 1));
    }, 2800);
    return () => window.clearInterval(timer);
  }, [currentReel?.id, resolvedReelSlides.length, isPlaying]);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    if (isPlaying) {
      vid.play().catch(() => {});
    } else {
      vid.pause();
    }
  }, [isPlaying, currentReel?.id, resolvedReelMediaUrl]);

  const handleSubmitComment = async () => {
    if (!currentReel) return;
    const clean = commentDraft.trim();
    if (!clean || commentBusy) return;
    setCommentBusy(true);
    try {
      await onAddComment(currentReel.id, clean);
      setCommentDraft("");
    } finally {
      setCommentBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Campus Reels</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Short videos &amp; photo reels stored offline — beam directly to nearby phones.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {onOpenReceive ? (
            <button
              type="button"
              onClick={onOpenReceive}
              className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-sm font-semibold hover:bg-slate-50 dark:hover:bg-slate-700 inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download size={15} aria-hidden="true" />
              Receive
            </button>
          ) : null}
          <button
            type="button"
            onClick={onOpenCreate}
            className="min-h-[44px] px-4 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Film size={16} aria-hidden="true" />
            Create Reel
          </button>
        </div>
      </div>

      {!currentReel ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center">
          <Film
            size={32}
            className="mx-auto text-slate-300 dark:text-slate-600 mb-3"
            aria-hidden="true"
          />
          <p className="text-sm font-medium text-slate-800 dark:text-slate-100">No reels yet</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Create the first Campus Reel from a short video or photo stack, or tap Receive to load
            one from a nearby phone.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Vertical 9:16 Stage */}
          <div className="lg:col-span-6 flex flex-col items-center">
            <div className="relative w-full max-w-[380px] aspect-[9/16] rounded-3xl overflow-hidden bg-slate-950 shadow-lg border border-slate-200 dark:border-slate-800">
              {resolvedReelMediaUrl && currentReel.mediaMime?.startsWith("video/") ? (
                <video
                  ref={videoRef}
                  key={currentReel.id}
                  src={resolvedReelMediaUrl}
                  loop
                  muted={isMuted}
                  playsInline
                  autoPlay
                  className={`w-full h-full object-cover ${
                    FILTER_CLASSES[currentReel.reelFilter || "natural"]
                  }`}
                />
              ) : resolvedReelSlides.length > 0 ? (
                <img
                  key={`${currentReel.id}-${slideIdx}`}
                  src={resolvedReelSlides[slideIdx % resolvedReelSlides.length]}
                  alt={currentReel.caption || currentReel.spotLabel}
                  referrerPolicy="no-referrer"
                  className={`w-full h-full object-cover ${
                    isPlaying ? "cr-kenburns" : ""
                  } ${FILTER_CLASSES[currentReel.reelFilter || "natural"]}`}
                />
              ) : resolvedReelMediaUrl ? (
                <img
                  src={resolvedReelMediaUrl}
                  alt={currentReel.caption || currentReel.spotLabel}
                  referrerPolicy="no-referrer"
                  className={`w-full h-full object-cover ${
                    isPlaying ? "cr-kenburns" : ""
                  } ${FILTER_CLASSES[currentReel.reelFilter || "natural"]}`}
                />
              ) : (
                <div className={`w-full h-full ${isPlaying ? "cr-kenburns" : ""}`}>
                  <EditorialArtwork
                    preset={currentReel.visualPreset || "amphitheatre"}
                    spotLabel={currentReel.spotLabel}
                    aspect="reel"
                  />
                </div>
              )}

              {/* Measured bottom scrim for 4.5:1 legibility */}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/85 via-black/45 to-transparent" />

              {/* Top controls */}
              <div className="absolute top-3 left-3 right-3 flex items-center justify-between">
                {currentReel.slideUrls && currentReel.slideUrls.length > 1 ? (
                  <div className="flex gap-1 flex-1 mr-3">
                    {currentReel.slideUrls.map((_, idx) => (
                      <div
                        key={idx}
                        className={`h-1 flex-1 rounded-full ${
                          idx === slideIdx ? "bg-white" : "bg-white/35"
                        }`}
                      />
                    ))}
                  </div>
                ) : (
                  <span className="text-xs font-medium text-white/90 bg-black/35 backdrop-blur-xs px-2.5 py-1 rounded-lg">
                    {currentReel.soundMood || "Campus Reel"}
                  </span>
                )}

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIsPlaying((p) => !p)}
                    className="w-9 h-9 rounded-full bg-black/45 text-white flex items-center justify-center backdrop-blur-xs hover:bg-black/65 cursor-pointer"
                    aria-label={isPlaying ? "Pause reel" : "Play reel"}
                  >
                    {isPlaying ? <Pause size={15} /> : <Play size={15} />}
                  </button>
                  {currentReel.mediaMime?.startsWith("video/") ? (
                    <button
                      type="button"
                      onClick={() => setIsMuted((m) => !m)}
                      className="w-9 h-9 rounded-full bg-black/45 text-white flex items-center justify-center backdrop-blur-xs hover:bg-black/65 cursor-pointer"
                      aria-label={isMuted ? "Unmute" : "Mute"}
                    >
                      {isMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
                    </button>
                  ) : null}
                </div>
              </div>

              {/* Bottom info overlay */}
              <div className="absolute inset-x-0 bottom-0 p-4 text-white">
                <div className="flex items-end justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold truncate">{currentReel.author}</p>
                    <p className="text-xs text-white/80 mt-0.5">
                      {currentReel.spotLabel}
                      {currentReel.distance !== undefined ? ` · ${currentReel.distance}m away` : ""}
                    </p>
                    {currentReel.caption ? (
                      <p className="text-xs text-white/95 mt-2 leading-relaxed line-clamp-3">
                        {currentReel.caption}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-col items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onToggleLike(currentReel.id)}
                      className="flex flex-col items-center gap-1 min-w-[44px] py-1 cursor-pointer"
                      aria-label="Like reel"
                    >
                      <span
                        className={`w-10 h-10 rounded-full flex items-center justify-center backdrop-blur-xs ${
                          currentReel.likedByMe
                            ? "bg-rose-500 text-white"
                            : "bg-black/45 text-white hover:bg-black/65"
                        }`}
                      >
                        <Heart
                          size={18}
                          fill={currentReel.likedByMe ? "currentColor" : "none"}
                        />
                      </span>
                      <span className="text-xs font-semibold tabular-nums">
                        {currentReel.likes}
                      </span>
                    </button>

                    {onShareMedia ? (
                      <button
                        type="button"
                        onClick={() => onShareMedia(currentReel)}
                        className="flex flex-col items-center gap-1 min-w-[44px] py-1 cursor-pointer"
                        aria-label="Beam or share reel offline"
                      >
                        <span className="w-10 h-10 rounded-full bg-black/45 text-white hover:bg-black/65 flex items-center justify-center backdrop-blur-xs">
                          <Share2 size={17} />
                        </span>
                        <span className="text-[11px] font-semibold">Beam</span>
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>

            {/* Reel prev / next switcher */}
            {reels.length > 1 ? (
              <div className="flex items-center gap-3 mt-3">
                <button
                  type="button"
                  onClick={() =>
                    setActiveIndex((prev) => (prev - 1 + reels.length) % reels.length)
                  }
                  className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 inline-flex items-center gap-1 text-xs font-semibold cursor-pointer"
                >
                  <ChevronLeft size={15} />
                  Previous
                </button>
                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {activeIndex + 1} / {reels.length}
                </span>
                <button
                  type="button"
                  onClick={() => setActiveIndex((prev) => (prev + 1) % reels.length)}
                  className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 inline-flex items-center gap-1 text-xs font-semibold cursor-pointer"
                >
                  Next
                  <ChevronRight size={15} />
                </button>
              </div>
            ) : null}
          </div>

          {/* Right column: Up Next queue + Live replies */}
          <div className="lg:col-span-6 space-y-4">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
                Up Next Nearby
              </h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {reels.map((reel, index) => (
                  <button
                    key={reel.id}
                    type="button"
                    onClick={() => setActiveIndex(index)}
                    className={`w-full text-left py-2.5 px-2.5 rounded-xl flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      index === activeIndex
                        ? "bg-blue-50/80 dark:bg-blue-950/50"
                        : "hover:bg-slate-50 dark:hover:bg-slate-800/60"
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {reel.spotLabel}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {reel.author}
                        {reel.distance !== undefined ? ` · ${reel.distance}m` : ""} ·{" "}
                        {reel.likes} likes
                      </p>
                    </div>
                    <span className="text-xs font-medium text-blue-600 dark:text-blue-400 shrink-0">
                      {index === activeIndex ? "Playing" : "Watch"}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
                Replies ({currentReel.comments.length})
              </h3>
              <div className="space-y-2 max-h-48 overflow-y-auto mb-3">
                {currentReel.comments.length === 0 ? (
                  <p className="text-xs text-slate-400 dark:text-slate-500">
                    Drop the first reply on this campus reel.
                  </p>
                ) : (
                  currentReel.comments.map((c) => (
                    <div
                      key={c.id}
                      className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed"
                    >
                      <strong className="text-slate-900 dark:text-slate-100">{c.author}</strong>{" "}
                      <span>{c.text}</span>
                    </div>
                  ))
                )}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={commentDraft}
                  onChange={(e) => setCommentDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleSubmitComment();
                    }
                  }}
                  placeholder="Write an anonymous comment…"
                  className="flex-1 min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={commentBusy || !commentDraft.trim()}
                  onClick={handleSubmitComment}
                  className="min-h-[40px] px-3.5 rounded-xl bg-blue-600 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  Reply
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
