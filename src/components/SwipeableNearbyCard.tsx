import { type ReactNode, useRef, useState } from "react";
import {
  motion,
  useMotionValue,
  useMotionValueEvent,
  useTransform,
  type PanInfo,
} from "motion/react";
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  EyeOff,
  Hand,
  Lock,
  Unlock,
} from "lucide-react";
import { useTheme } from "../hooks/useTheme";

export type SwipeWaveMode = "wave" | "reply" | "chat" | "waiting";

type SwipeIntent = "idle" | "wave" | "wave-ready" | "dismiss" | "dismiss-ready";

const SWIPE_START_THRESHOLD = 10;
const SWIPE_DISTANCE_THRESHOLD = 84;
const SWIPE_VELOCITY_THRESHOLD = 450;

export function SwipeableNearbyCard({
  enabled,
  dragDisabled = false,
  isFavorited = false,
  waveMode,
  cardClassName,
  onSwipeRight,
  onSwipeLeft,
  children,
}: Readonly<{
  enabled: boolean;
  dragDisabled?: boolean;
  isFavorited?: boolean;
  waveMode: SwipeWaveMode;
  cardClassName: string;
  onSwipeRight: () => void;
  onSwipeLeft: () => void;
  children: ReactNode;
}>) {
  const { isDark } = useTheme();
  const x = useMotionValue(0);
  const isDraggingRef = useRef(false);
  const [swipeIntent, setSwipeIntent] = useState<SwipeIntent>("idle");

  // Update discrete swipe intent only when crossing thresholds (keeps 60fps smooth)
  useMotionValueEvent(x, "change", (latest) => {
    let next: SwipeIntent = "idle";
    if (latest >= SWIPE_DISTANCE_THRESHOLD) {
      next = "wave-ready";
    } else if (latest >= SWIPE_START_THRESHOLD) {
      next = "wave";
    } else if (latest <= -SWIPE_DISTANCE_THRESHOLD) {
      next = "dismiss-ready";
    } else if (latest <= -SWIPE_START_THRESHOLD) {
      next = "dismiss";
    }
    setSwipeIntent((prev) => (prev === next ? prev : next));
  });

  // Resting & active border/accent palette
  const restBorder = isFavorited
    ? isDark
      ? "#b45309"
      : "#fcd34d"
    : isDark
    ? "#334155"
    : "#e2e8f0";
  const waveBorderSoft =
    waveMode === "chat"
      ? "#34d399"
      : waveMode === "waiting"
      ? "#94a3b8"
      : "#60a5fa";
  const waveBorderStrong =
    waveMode === "chat"
      ? "#059669"
      : waveMode === "waiting"
      ? "#475569"
      : "#2563eb";

  // Continuous color-shifting border reacting from the very first pixels of drag
  const borderColor = useTransform(
    x,
    [-SWIPE_DISTANCE_THRESHOLD, -18, 0, 18, SWIPE_DISTANCE_THRESHOLD],
    ["#e11d48", "#fb7185", restBorder, waveBorderSoft, waveBorderStrong]
  );

  // Subtle directional card tint reacting smoothly to swipe progress
  const waveTintOpacity = useTransform(x, [6, SWIPE_DISTANCE_THRESHOLD], [0, 0.08]);
  const dismissTintOpacity = useTransform(x, [-6, -SWIPE_DISTANCE_THRESHOLD], [0, 0.08]);

  // Leading-edge accent bars that light up immediately when drag begins
  const leftEdgeAccentOpacity = useTransform(x, [4, 28], [0, 1]);
  const rightEdgeAccentOpacity = useTransform(x, [-4, -28], [0, 1]);

  // Subtle directional edge arrows on the card that nudge & brighten as user swipes
  const rightArrowX = useTransform(x, [0, SWIPE_DISTANCE_THRESHOLD], [0, 4]);
  const rightArrowOpacity = useTransform(x, [-24, 0, 28], [0.05, 0.45, 1]);
  const leftArrowX = useTransform(x, [0, -SWIPE_DISTANCE_THRESHOLD], [0, -4]);
  const leftArrowOpacity = useTransform(x, [24, 0, -28], [0.05, 0.45, 1]);

  // Backdrop reveal layers
  const rightActionOpacity = useTransform(x, [6, 72], [0, 1]);
  const rightActionScale = useTransform(x, [6, SWIPE_DISTANCE_THRESHOLD], [0.9, 1.04]);
  const rightBackdropChevronX = useTransform(x, [10, SWIPE_DISTANCE_THRESHOLD], [-6, 3]);

  const leftActionOpacity = useTransform(x, [-6, -72], [0, 1]);
  const leftActionScale = useTransform(x, [-6, -SWIPE_DISTANCE_THRESHOLD], [0.9, 1.04]);
  const leftBackdropChevronX = useTransform(x, [-10, -SWIPE_DISTANCE_THRESHOLD], [6, -3]);

  const rightRevealBg =
    waveMode === "chat"
      ? swipeIntent === "wave-ready"
        ? "bg-emerald-700"
        : "bg-emerald-600"
      : waveMode === "waiting"
      ? "bg-slate-600"
      : swipeIntent === "wave-ready"
      ? "bg-blue-700"
      : "bg-blue-600";

  const waveTintClass =
    waveMode === "chat"
      ? "bg-emerald-500"
      : waveMode === "waiting"
      ? "bg-slate-500"
      : "bg-blue-500";

  const leftEdgeAccentClass =
    waveMode === "chat"
      ? "bg-emerald-500"
      : waveMode === "waiting"
      ? "bg-slate-500"
      : "bg-blue-600";

  const rightArrowColorClass =
    swipeIntent === "wave" || swipeIntent === "wave-ready"
      ? waveMode === "chat"
        ? "text-emerald-600 dark:text-emerald-400"
        : waveMode === "waiting"
        ? "text-slate-600 dark:text-slate-300"
        : "text-blue-600 dark:text-blue-400"
      : "text-slate-300 dark:text-slate-600 group-hover:text-blue-400";

  const leftArrowColorClass =
    swipeIntent === "dismiss" || swipeIntent === "dismiss-ready"
      ? "text-rose-600 dark:text-rose-400"
      : "text-slate-300 dark:text-slate-600 group-hover:text-rose-400";

  const rightRevealLabel =
    swipeIntent === "wave-ready"
      ? waveMode === "chat"
        ? "Release to open"
        : waveMode === "reply"
        ? "Release to reply"
        : waveMode === "waiting"
        ? "Already waved"
        : "Release to Wave"
      : waveMode === "chat"
      ? "Open chat"
      : waveMode === "reply"
      ? "Reply to wave"
      : waveMode === "waiting"
      ? "Wave waiting"
      : "Send Wave";

  const leftRevealLabel =
    swipeIntent === "dismiss-ready" ? "Release to dismiss" : "Dismiss";

  const RightIcon =
    waveMode === "chat" ? Unlock : waveMode === "waiting" ? Lock : Hand;

  const handleDragStart = () => {
    isDraggingRef.current = true;
  };

  const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    const swipedRight =
      info.offset.x >= SWIPE_DISTANCE_THRESHOLD ||
      (info.velocity.x >= SWIPE_VELOCITY_THRESHOLD && info.offset.x >= 36);
    const swipedLeft =
      info.offset.x <= -SWIPE_DISTANCE_THRESHOLD ||
      (info.velocity.x <= -SWIPE_VELOCITY_THRESHOLD && info.offset.x <= -36);

    if (swipedRight) {
      onSwipeRight();
    } else if (swipedLeft) {
      onSwipeLeft();
    }

    setSwipeIntent("idle");
    window.setTimeout(() => {
      isDraggingRef.current = false;
    }, 60);
  };

  if (!enabled) {
    return <li className={cardClassName}>{children}</li>;
  }

  return (
    <motion.li
      layout
      initial={{ opacity: 0, x: -48 }}
      animate={{ opacity: 1, x: 0, transition: { duration: 0.22, ease: "easeOut" } }}
      exit={{
        opacity: 0,
        x: -240,
        height: 0,
        marginTop: 0,
        marginBottom: 0,
        transition: { duration: 0.22, ease: "easeOut" },
      }}
      data-swipe-intent={swipeIntent}
      className="relative overflow-hidden rounded-xl select-none"
    >
      {/* Revealed action backdrop behind the swipeable card */}
      <div
        aria-hidden="true"
        className="absolute inset-0 flex items-stretch justify-between pointer-events-none"
      >
        <motion.div
          style={{ opacity: rightActionOpacity }}
          className={`flex-1 ${rightRevealBg} text-white px-4 flex items-center justify-start gap-1.5 transition-colors duration-150`}
        >
          <motion.span
            style={{ scale: rightActionScale }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-tight"
          >
            <RightIcon size={15} />
            <span>{rightRevealLabel}</span>
            <motion.span
              style={{ x: rightBackdropChevronX }}
              className="inline-flex items-center opacity-85"
            >
              <ChevronsRight size={14} />
            </motion.span>
          </motion.span>
        </motion.div>

        <motion.div
          style={{ opacity: leftActionOpacity }}
          className={`flex-1 ${
            swipeIntent === "dismiss-ready" ? "bg-rose-700" : "bg-rose-600"
          } text-white px-4 flex items-center justify-end gap-1.5 transition-colors duration-150`}
        >
          <motion.span
            style={{ scale: leftActionScale }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-tight"
          >
            <motion.span
              style={{ x: leftBackdropChevronX }}
              className="inline-flex items-center opacity-85"
            >
              <ChevronsLeft size={14} />
            </motion.span>
            <span>{leftRevealLabel}</span>
            <EyeOff size={15} />
          </motion.span>
        </motion.div>
      </div>

      {/* Foreground draggable card with reactive border, tint & directional arrows */}
      <motion.div
        drag={dragDisabled ? false : "x"}
        dragDirectionLock
        dragConstraints={{ left: -140, right: 140 }}
        dragElastic={0.18}
        dragSnapToOrigin
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onClickCapture={(event) => {
          if (isDraggingRef.current) {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
        style={{ x, borderColor, touchAction: "pan-y" }}
        data-swipeable-card="true"
        className={`group relative z-10 overflow-hidden ${
          dragDisabled ? "" : "cursor-grab active:cursor-grabbing"
        } ${
          swipeIntent === "wave-ready"
            ? waveMode === "chat"
              ? "shadow-[0_0_0_2px_rgba(5,150,105,0.22)]"
              : waveMode === "waiting"
              ? "shadow-[0_0_0_2px_rgba(71,85,105,0.18)]"
              : "shadow-[0_0_0_2px_rgba(37,99,235,0.22)]"
            : swipeIntent === "dismiss-ready"
            ? "shadow-[0_0_0_2px_rgba(225,29,72,0.22)]"
            : ""
        } ${cardClassName}`}
      >
        {/* Subtle directional tint overlays */}
        <motion.div
          aria-hidden="true"
          style={{ opacity: waveTintOpacity }}
          className={`pointer-events-none absolute inset-0 ${waveTintClass}`}
        />
        <motion.div
          aria-hidden="true"
          style={{ opacity: dismissTintOpacity }}
          className="pointer-events-none absolute inset-0 bg-rose-500"
        />

        {/* Immediate leading-edge color accent bars */}
        <motion.span
          aria-hidden="true"
          style={{ opacity: leftEdgeAccentOpacity }}
          className={`pointer-events-none absolute inset-y-0 left-0 w-1 ${leftEdgeAccentClass}`}
        />
        <motion.span
          aria-hidden="true"
          style={{ opacity: rightEdgeAccentOpacity }}
          className="pointer-events-none absolute inset-y-0 right-0 w-1 bg-rose-600"
        />

        {/* Subtle reactive directional edge arrows (left = dismiss, right = wave) */}
        {!dragDisabled ? (
          <>
            <motion.span
              aria-hidden="true"
              style={{ x: leftArrowX, opacity: leftArrowOpacity }}
              className={`pointer-events-none absolute left-1 top-1/2 -translate-y-1/2 transition-colors duration-150 ${leftArrowColorClass}`}
            >
              <ChevronLeft size={13} strokeWidth={2.25} />
            </motion.span>
            <motion.span
              aria-hidden="true"
              style={{ x: rightArrowX, opacity: rightArrowOpacity }}
              className={`pointer-events-none absolute right-1 top-1/2 -translate-y-1/2 transition-colors duration-150 ${rightArrowColorClass}`}
            >
              <ChevronRight size={13} strokeWidth={2.25} />
            </motion.span>
          </>
        ) : null}

        <div className="relative z-10">{children}</div>
      </motion.div>
    </motion.li>
  );
}
