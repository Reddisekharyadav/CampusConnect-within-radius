import { useEffect, useRef, useState } from "react";
import {
  Ban,
  Hand,
  Image as ImageIcon,
  Lock,
  MessageCircle,
  RefreshCw,
  Send,
  Shield,
  Unlock,
  Users,
  X,
} from "lucide-react";
import { ActivityTagList, resolveUserActivityTags } from "./ActivityTagBadges";
import type {
  DirectMessage,
  DmThreadSummary,
  LoungeMessage,
  NearbyUser,
  PublicGender,
} from "../types";

function ThreadGenderBadge({ gender }: Readonly<{ gender?: PublicGender }>) {
  if (gender === "male") {
    return (
      <span
        data-gender="male"
        className="inline-flex items-center gap-1 rounded-md border border-sky-200 dark:border-sky-800/80 bg-sky-50 dark:bg-sky-950/60 px-1.5 py-0.5 text-[11px] font-semibold text-sky-700 dark:text-sky-300 whitespace-nowrap shrink-0"
      >
        <span aria-hidden="true">♂</span>
        Male
      </span>
    );
  }
  if (gender === "female") {
    return (
      <span
        data-gender="female"
        className="inline-flex items-center gap-1 rounded-md border border-rose-200 dark:border-rose-800/80 bg-rose-50 dark:bg-rose-950/60 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300 whitespace-nowrap shrink-0"
      >
        <span aria-hidden="true">♀</span>
        Female
      </span>
    );
  }
  return null;
}

interface AnonymousChatProps {
  myHandle: string;
  isAnonymous: boolean;
  onToggleAnonymous: () => void;
  onShuffleAlias: () => void;
  nearbyUsers: NearbyUser[];
  loungeMessages: LoungeMessage[];
  activePeer: NearbyUser | null;
  onSelectPeer: (user: NearbyUser | null) => void;
  directMessages: DirectMessage[];
  dmThreads: DmThreadSummary[];
  onSendLounge: (text: string, photoDataUrl?: string) => Promise<void>;
  onSendDirect: (peerUsername: string, text: string, photoDataUrl?: string) => Promise<void>;
  onRequestBlockUser: (username: string, displayName: string) => void;
  radius: number;
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

async function compressImageToDataUrl(file: File, maxDim = 960): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file"));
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
        resolve(canvas.toDataURL("image/jpeg", 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function AnonymousChat({
  myHandle,
  isAnonymous,
  onToggleAnonymous,
  onShuffleAlias,
  nearbyUsers,
  loungeMessages,
  activePeer,
  onSelectPeer,
  directMessages,
  dmThreads,
  onSendLounge,
  onSendDirect,
  onRequestBlockUser,
  radius,
}: Readonly<AnonymousChatProps>) {
  const [draft, setDraft] = useState("");
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [attachError, setAttachError] = useState("");
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const threadByPeerKey = new Map(
    dmThreads.map((t) => [t.peer.toLowerCase(), t])
  );
  const myKey = myHandle.toLowerCase();

  // Compute active peer thread status (from live messages + server thread summary)
  const activeSummary = activePeer
    ? threadByPeerKey.get(activePeer.username.toLowerCase())
    : undefined;
  const activeStatus = (() => {
    if (!activePeer) return "none" as const;
    if (directMessages.length > 0) {
      const firstFrom = directMessages[0].from.toLowerCase();
      const hasReply = directMessages.some((m) => m.from.toLowerCase() !== firstFrom);
      return hasReply ? ("unlocked" as const) : ("pending_reply" as const);
    }
    return activeSummary?.status ?? ("none" as const);
  })();
  const activeOpenerKey =
    directMessages.length > 0
      ? directMessages[0].from.toLowerCase()
      : activeSummary?.openerBy?.toLowerCase() ?? null;
  const isWaitingForReply =
    Boolean(activePeer) && activeStatus === "pending_reply" && activeOpenerKey === myKey;
  const isIncomingWave =
    Boolean(activePeer) && activeStatus === "pending_reply" && activeOpenerKey !== myKey;
  const isUnlocked = Boolean(activePeer) && activeStatus === "unlocked";

  // Include active/incoming wave peers not currently present in nearbyUsers
  const nearbyByKey = new Map(nearbyUsers.map((u) => [u.username.toLowerCase(), u]));
  const resolveLivePeerGender = (peerUsername: string): PublicGender | undefined => {
    const key = peerUsername.toLowerCase();
    return nearbyByKey.get(key)?.gender ?? threadByPeerKey.get(key)?.peerGender;
  };
  const activePeerLiveGender = activePeer
    ? resolveLivePeerGender(activePeer.username)
    : undefined;

  const extraThreadPeers: NearbyUser[] = dmThreads
    .filter((t) => !nearbyByKey.has(t.peer.toLowerCase()))
    .map((t) => ({
      username: t.peer,
      bio: "",
      distance: 0,
      isAnonymous: true,
      gender: t.peerGender,
    }));

  const threadCount = activePeer ? directMessages.length : loungeMessages.length;

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [threadCount, activePeer?.username]);

  const handleAttachPhoto = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setAttachError("");
    if (!file.type.startsWith("image/")) {
      setAttachError("Please choose an image file (JPG, PNG, WebP).");
      return;
    }
    try {
      const dataUrl = await compressImageToDataUrl(file);
      setPhotoPreview(dataUrl);
    } catch {
      setAttachError("Could not process that photo.");
    }
  };

  const handleSend = async (event?: React.FormEvent) => {
    event?.preventDefault();
    const clean = draft.trim();
    if ((!clean && !photoPreview) || sending || isWaitingForReply) return;
    setSending(true);
    setAttachError("");
    try {
      if (activePeer) {
        await onSendDirect(activePeer.username, clean, photoPreview || undefined);
      } else {
        await onSendLounge(clean, photoPreview || undefined);
      }
      setDraft("");
      setPhotoPreview(null);
    } catch (err: unknown) {
      const serverMsg =
        typeof err === "object" &&
        err !== null &&
        "response" in err &&
        typeof (err as { response?: { data?: { error?: unknown } } }).response?.data?.error ===
          "string"
          ? (err as { response?: { data?: { error?: string } } }).response?.data?.error
          : undefined;
      setAttachError(serverMsg || "Could not send message. Please try again.");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* Left sidebar: Nearby Lounge + 1-on-1 nearby threads */}
      <aside className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden">
        <div className="border-b border-slate-100 dark:border-slate-800 p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Anonymous Chat
            </h2>
            <button
              type="button"
              onClick={onToggleAnonymous}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                isAnonymous
                  ? "bg-blue-600 text-white"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
              }`}
              title="Toggle Anonymous Mode"
            >
              <Shield size={13} aria-hidden="true" />
              {isAnonymous ? "Anonymous On" : "Profile Mode"}
            </button>
          </div>
          <div className="mt-2 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="truncate">
              Chatting as{" "}
              <strong className="text-slate-800 dark:text-slate-100">{myHandle}</strong>
            </span>
            {isAnonymous ? (
              <button
                type="button"
                onClick={onShuffleAlias}
                className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 font-medium whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw size={12} aria-hidden="true" />
                New alias
              </button>
            ) : null}
          </div>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800 overflow-y-auto max-h-[260px] lg:max-h-[480px]">
          <button
            type="button"
            onClick={() => onSelectPeer(null)}
            className={`w-full text-left px-4 py-3.5 flex items-center gap-3 transition-colors cursor-pointer ${
              activePeer === null
                ? "bg-blue-50/70 dark:bg-blue-950/50"
                : "hover:bg-slate-50 dark:hover:bg-slate-800/60"
            }`}
          >
            <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
              <Users size={18} aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  Nearby Radius Lounge
                </span>
                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {radius}m
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                Location-only group chat · No ID required
              </p>
            </div>
          </button>

          {[...extraThreadPeers, ...nearbyUsers].map((user) => {
            const selected =
              activePeer?.username.toLowerCase() === user.username.toLowerCase();
            const label = user.isAnonymous ? user.username : user.fullName || user.username;
            const summary = threadByPeerKey.get(user.username.toLowerCase());
            const badgeText =
              summary?.status === "unlocked"
                ? "Unlocked"
                : summary?.isIncomingOpener
                ? "Wave received"
                : summary?.status === "pending_reply"
                ? "Waiting"
                : null;
            return (
              <button
                key={user.username}
                type="button"
                onClick={() => onSelectPeer(user)}
                className={`w-full text-left px-4 py-3.5 flex items-center gap-3 transition-colors cursor-pointer ${
                  selected
                    ? "bg-blue-50/70 dark:bg-blue-950/50"
                    : "hover:bg-slate-50 dark:hover:bg-slate-800/60"
                }`}
              >
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center text-sm font-semibold shrink-0 ${
                    user.isAnonymous
                      ? "bg-slate-900 dark:bg-slate-700 text-white"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                  }`}
                >
                  {user.isAnonymous ? "?" : label.slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {label}
                      </span>
                      <ThreadGenderBadge gender={resolveLivePeerGender(user.username)} />
                    </div>
                    <span className="text-xs font-mono tabular-nums text-blue-600 dark:text-blue-400 shrink-0">
                      {user.distance > 0 ? `${user.distance}m` : "Chat"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-0.5">
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {summary?.lastMessage ||
                        (resolveUserActivityTags(user).length > 0
                          ? resolveUserActivityTags(user).join(" · ")
                          : user.isAnonymous
                          ? "Anonymous nearby · 1-msg wave"
                          : user.bio || "Nearby student")}
                    </p>
                    {badgeText ? (
                      <span
                        className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md shrink-0 ${
                          summary?.status === "unlocked"
                            ? "bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300"
                            : summary?.isIncomingOpener
                            ? "bg-blue-600 text-white"
                            : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                        }`}
                      >
                        {badgeText}
                      </span>
                    ) : null}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Right panel: Active message stream */}
      <section className="lg:col-span-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col h-[520px] lg:h-[580px] overflow-hidden">
        <div className="border-b border-slate-100 dark:border-slate-800 px-5 py-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                {activePeer
                  ? `Whisper with ${activePeer.isAnonymous ? activePeer.username : activePeer.fullName || activePeer.username}`
                  : "Nearby Radius Lounge"}
              </h3>
              <ThreadGenderBadge gender={activePeerLiveGender} />
              {isUnlocked ? (
                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 dark:bg-emerald-950/70 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 shrink-0">
                  <Unlock size={11} aria-hidden="true" />
                  Unlocked
                </span>
              ) : isWaitingForReply ? (
                <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 shrink-0">
                  <Lock size={11} aria-hidden="true" />
                  Waiting for reply
                </span>
              ) : isIncomingWave ? (
                <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 dark:bg-blue-950/70 px-2 py-0.5 text-[11px] font-semibold text-blue-700 dark:text-blue-300 shrink-0">
                  <Hand size={11} aria-hidden="true" />
                  Wave received
                </span>
              ) : null}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {activePeer
                ? isUnlocked
                  ? "Reply received — both of you can chat freely any time"
                  : isWaitingForReply
                  ? "One-message wave sent · Chat unlocks only if they reply"
                  : isIncomingWave
                  ? "Reply to this wave to unlock free chat, or ignore to leave closed"
                  : `${activePeer.distance > 0 ? `${activePeer.distance}m away · ` : ""}Send 1 anonymous wave — chat unlocks if they reply`
                : `Live location-based room · Everyone within ${radius}m can reply anonymously`}
            </p>
            {activePeer ? (() => {
              const livePeer = nearbyUsers.find(
                (u) => u.username.toLowerCase() === activePeer.username.toLowerCase()
              );
              const peerTags = resolveUserActivityTags(livePeer ?? activePeer);
              return peerTags.length > 0 ? (
                <ActivityTagList tags={peerTags} compact className="mt-1.5" />
              ) : null;
            })() : null}
          </div>
          {activePeer ? (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  onRequestBlockUser(
                    activePeer.username,
                    activePeer.isAnonymous
                      ? activePeer.username
                      : activePeer.fullName || activePeer.username
                  )
                }
                aria-label={`Block ${
                  activePeer.isAnonymous
                    ? activePeer.username
                    : activePeer.fullName || activePeer.username
                }`}
                className="min-h-[34px] px-2.5 rounded-lg border border-rose-200 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/80 text-xs font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Ban size={13} aria-hidden="true" />
                Block
              </button>
              <button
                type="button"
                onClick={() => onSelectPeer(null)}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Back to Lounge
              </button>
            </div>
          ) : null}
        </div>

        <div
          ref={scrollRef}
          className="flex-1 overflow-y-auto px-5 py-4 space-y-3 bg-slate-50/50 dark:bg-slate-950/60"
          role="log"
          aria-live="polite"
        >
          {activePeer === null ? (
            loungeMessages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-slate-500 dark:text-slate-400 px-6">
                <MessageCircle
                  size={28}
                  className="text-slate-300 dark:text-slate-600 mb-2"
                  aria-hidden="true"
                />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  No nearby messages yet
                </p>
                <p className="text-xs mt-1">
                  Say hello anonymously—only your distance and session alias are visible.
                </p>
              </div>
            ) : (
              loungeMessages.map((msg) => {
                const isMine = msg.senderAlias.toLowerCase() === myHandle.toLowerCase();
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isMine ? "items-end" : "items-start"}`}
                  >
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 mb-1 px-1">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        {msg.senderAlias}
                      </span>
                      {msg.distance !== undefined ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">~{msg.distance}m</span>
                        </>
                      ) : null}
                      <span aria-hidden="true">·</span>
                      <span>{formatTime(msg.timestamp)}</span>
                    </div>
                    <div
                      className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                        isMine
                          ? "bg-blue-600 text-white"
                          : "bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100"
                      }`}
                    >
                      {msg.photoDataUrl ? (
                        <img
                          src={msg.photoDataUrl}
                          alt="Shared in nearby chat"
                          referrerPolicy="no-referrer"
                          className="rounded-xl max-h-56 w-auto object-cover mb-2"
                        />
                      ) : null}
                      {msg.text ? <p className="whitespace-pre-wrap break-words">{msg.text}</p> : null}
                    </div>
                  </div>
                );
              })
            )
          ) : directMessages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center text-slate-500 dark:text-slate-400 px-6">
              <Hand size={28} className="text-blue-500 dark:text-blue-400 mb-2" aria-hidden="true" />
              <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                Send one anonymous opener ("wave")
              </p>
              <p className="text-xs mt-1 max-w-sm leading-relaxed">
                You get 1 message to say hello. If they reply, the chat unlocks and you can
                message freely. If not, no follow-ups or repeat pings are allowed.
              </p>
            </div>
          ) : (
            directMessages.map((msg) => {
              const isMine = msg.from.toLowerCase() === myHandle.toLowerCase();
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isMine ? "items-end" : "items-start"}`}
                >
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 mb-1 px-1">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      {msg.from}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{formatTime(msg.timestamp)}</span>
                  </div>
                  <div
                    className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                      isMine
                        ? "bg-blue-600 text-white"
                        : "bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100"
                    }`}
                  >
                    {msg.photoDataUrl ? (
                      <img
                        src={msg.photoDataUrl}
                        alt="Shared in direct whisper"
                        referrerPolicy="no-referrer"
                        className="rounded-xl max-h-56 w-auto object-cover mb-2"
                      />
                    ) : null}
                    {msg.text ? <p className="whitespace-pre-wrap break-words">{msg.text}</p> : null}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Composer */}
        {isWaitingForReply ? (
          <div className="border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/90 px-4 py-3.5 text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2.5">
            <Lock size={15} className="text-slate-400 dark:text-slate-500 shrink-0" aria-hidden="true" />
            <span>
              You sent your one anonymous opener. Chat unlocks automatically if they reply — no
              follow-ups or repeat pings.
            </span>
          </div>
        ) : (
          <form
            onSubmit={handleSend}
            className="border-t border-slate-100 dark:border-slate-800 p-3 bg-white dark:bg-slate-900"
          >
            {isIncomingWave ? (
              <div className="mb-2 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-100 dark:border-blue-900/80 px-3 py-2 text-xs text-blue-800 dark:text-blue-200">
                Replying will unlock free two-way chat with{" "}
                <strong>{activePeer?.username}</strong>.
              </div>
            ) : null}

            {photoPreview ? (
              <div className="relative inline-block mb-2">
                <img
                  src={photoPreview}
                  alt="Attachment preview"
                  className="h-20 w-20 rounded-xl object-cover border border-slate-200 dark:border-slate-700"
                />
                <button
                  type="button"
                  onClick={() => setPhotoPreview(null)}
                  className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-slate-900 dark:bg-slate-700 text-white flex items-center justify-center cursor-pointer"
                  aria-label="Remove attached photo"
                >
                  <X size={13} />
                </button>
              </div>
            ) : null}

            {attachError ? (
              <p className="text-xs text-red-600 dark:text-red-400 mb-2" role="alert">
                {attachError}
              </p>
            ) : null}

            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleAttachPhoto}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                aria-label="Attach photo"
                title="Attach photo"
              >
                <ImageIcon size={18} />
              </button>
              <input
                type="text"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder={
                  activePeer
                    ? activeStatus === "none"
                      ? `Send 1 anonymous wave to ${activePeer.username}…`
                      : isIncomingWave
                      ? `Reply to unlock chat with ${activePeer.username}…`
                      : `Message ${activePeer.username}…`
                    : "Message everyone nearby anonymously…"
                }
                className="flex-1 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none"
              />
              <button
                type="submit"
                disabled={sending || (!draft.trim() && !photoPreview)}
                className="min-h-[44px] px-4 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer"
              >
                {activePeer && activeStatus === "none" ? (
                  <>
                    <Hand size={16} aria-hidden="true" />
                    <span className="hidden sm:inline">Send Wave</span>
                  </>
                ) : (
                  <>
                    <Send size={16} aria-hidden="true" />
                    <span className="hidden sm:inline">
                      {isIncomingWave ? "Reply & Unlock" : "Send"}
                    </span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
