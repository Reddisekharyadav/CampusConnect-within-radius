import { type ReactNode, useRef } from "react";
import {
  motion,
  useMotionValue,
  useTransform,
  type PanInfo,
} from "motion/react";
import { EyeOff, Hand, Lock, Unlock } from "lucide-react";

export type SwipeWaveMode = "wave" | "reply" | "chat" | "waiting";

const SWIPE_DISTANCE_THRESHOLD = 84;
const SWIPE_VELOCITY_THRESHOLD = 450;

export function SwipeableNearbyCard({
  enabled,
  dragDisabled = false,
  waveMode,
  cardClassName,
  onSwipeRight,
  onSwipeLeft,
  children,
}: Readonly<{
  enabled: boolean;
  dragDisabled?: boolean;
  waveMode: SwipeWaveMode;
  cardClassName: string;
  onSwipeRight: () => void;
  onSwipeLeft: () => void;
  children: ReactNode;
}>) {
  const x = useMotionValue(0);
  const isDraggingRef = useRef(false);

  const rightActionOpacity = useTransform(x, [12, 76], [0, 1]);
  const rightActionScale = useTransform(x, [12, 84], [0.88, 1]);
  const leftActionOpacity = useTransform(x, [-12, -76], [0, 1]);
  const leftActionScale = useTransform(x, [-12, -84], [0.88, 1]);

  const rightRevealBg =
    waveMode === "chat"
      ? "bg-emerald-600"
      : waveMode === "waiting"
      ? "bg-slate-600"
      : "bg-blue-600";

  const rightRevealLabel =
    waveMode === "chat"
      ? "Open chat"
      : waveMode === "reply"
      ? "Reply to wave"
      : waveMode === "waiting"
      ? "Wave waiting"
      : "Send Wave";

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
      initial={false}
      exit={{
        opacity: 0,
        x: -240,
        height: 0,
        marginTop: 0,
        marginBottom: 0,
        transition: { duration: 0.22, ease: "easeOut" },
      }}
      className="relative overflow-hidden rounded-xl select-none"
    >
      {/* Revealed action backdrop behind the swipeable card */}
      <div
        aria-hidden="true"
        className="absolute inset-0 flex items-stretch justify-between pointer-events-none"
      >
        <motion.div
          style={{ opacity: rightActionOpacity }}
          className={`flex-1 ${rightRevealBg} text-white px-4 flex items-center justify-start gap-2`}
        >
          <motion.span
            style={{ scale: rightActionScale }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-tight"
          >
            <RightIcon size={15} />
            {rightRevealLabel}
          </motion.span>
        </motion.div>

        <motion.div
          style={{ opacity: leftActionOpacity }}
          className="flex-1 bg-rose-600 text-white px-4 flex items-center justify-end gap-2"
        >
          <motion.span
            style={{ scale: leftActionScale }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-tight"
          >
            Hide for session
            <EyeOff size={15} />
          </motion.span>
        </motion.div>
      </div>

      {/* Foreground draggable card */}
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
        style={{ x, touchAction: "pan-y" }}
        data-swipeable-card="true"
        className={`relative z-10 ${dragDisabled ? "" : "cursor-grab active:cursor-grabbing"} ${cardClassName}`}
      >
        {children}
      </motion.div>
    </motion.li>
  );
}
