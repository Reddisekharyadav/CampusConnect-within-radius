import {
  BookOpen,
  Coffee,
  Compass,
  Footprints,
  MessageCircle,
  Music,
  Smile,
  Sparkles,
  Utensils,
} from "lucide-react";
import type { ActivityMoodTag } from "../types";

export const MAX_ACTIVITY_TAGS = 3;

export interface ActivityMoodOption {
  value: ActivityMoodTag;
  label: string;
  category: "mood" | "activity";
  icon: typeof BookOpen;
  badgeClass: string;
  selectedClass: string;
}

export const ACTIVITY_MOOD_OPTIONS: ActivityMoodOption[] = [
  {
    value: "Free to talk",
    label: "Free to talk",
    category: "mood",
    icon: MessageCircle,
    badgeClass:
      "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/80 dark:bg-emerald-950/60 dark:text-emerald-300",
    selectedClass: "border-emerald-600 bg-emerald-600 text-white",
  },
  {
    value: "Studying",
    label: "Studying",
    category: "activity",
    icon: BookOpen,
    badgeClass:
      "border-indigo-200 bg-indigo-50 text-indigo-800 dark:border-indigo-800/80 dark:bg-indigo-950/60 dark:text-indigo-300",
    selectedClass: "border-indigo-600 bg-indigo-600 text-white",
  },
  {
    value: "Looking for lunch",
    label: "Looking for lunch",
    category: "activity",
    icon: Utensils,
    badgeClass:
      "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800/80 dark:bg-amber-950/60 dark:text-amber-300",
    selectedClass: "border-amber-600 bg-amber-600 text-white",
  },
  {
    value: "Coffee break",
    label: "Coffee break",
    category: "activity",
    icon: Coffee,
    badgeClass:
      "border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-800/80 dark:bg-orange-950/60 dark:text-orange-300",
    selectedClass: "border-orange-600 bg-orange-600 text-white",
  },
  {
    value: "Chilling",
    label: "Chilling",
    category: "mood",
    icon: Smile,
    badgeClass:
      "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800/80 dark:bg-sky-950/60 dark:text-sky-300",
    selectedClass: "border-sky-600 bg-sky-600 text-white",
  },
  {
    value: "Gym / Walk",
    label: "Gym / Walk",
    category: "activity",
    icon: Footprints,
    badgeClass:
      "border-teal-200 bg-teal-50 text-teal-800 dark:border-teal-800/80 dark:bg-teal-950/60 dark:text-teal-300",
    selectedClass: "border-teal-600 bg-teal-600 text-white",
  },
  {
    value: "Exploring",
    label: "Exploring",
    category: "activity",
    icon: Compass,
    badgeClass:
      "border-violet-200 bg-violet-50 text-violet-800 dark:border-violet-800/80 dark:bg-violet-950/60 dark:text-violet-300",
    selectedClass: "border-violet-600 bg-violet-600 text-white",
  },
  {
    value: "Jamming",
    label: "Jamming",
    category: "activity",
    icon: Music,
    badgeClass:
      "border-pink-200 bg-pink-50 text-pink-800 dark:border-pink-800/80 dark:bg-pink-950/60 dark:text-pink-300",
    selectedClass: "border-pink-600 bg-pink-600 text-white",
  },
];

const OPTION_BY_LOWER = new Map<string, ActivityMoodOption>(
  ACTIVITY_MOOD_OPTIONS.map((opt) => [opt.value.toLowerCase(), opt])
);

export function resolveUserActivityTags(user: {
  activityTags?: string[];
  vibe?: string;
}): string[] {
  const seen = new Set<string>();
  const out: string[] = [];

  if (Array.isArray(user.activityTags)) {
    for (const raw of user.activityTags) {
      const clean = typeof raw === "string" ? raw.trim() : "";
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(clean);
      if (out.length >= MAX_ACTIVITY_TAGS) break;
    }
  }

  if (out.length === 0 && typeof user.vibe === "string" && user.vibe.trim()) {
    out.push(user.vibe.trim());
  }

  return out;
}

export function ActivityTagBadge({
  tag,
  compact = false,
}: Readonly<{
  tag: string;
  compact?: boolean;
}>) {
  const meta = OPTION_BY_LOWER.get(tag.toLowerCase());
  const Icon = meta?.icon ?? Sparkles;
  const colorClass =
    meta?.badgeClass ??
    "border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300";

  return (
    <span
      data-activity-tag={tag}
      className={`inline-flex items-center gap-1 rounded-md border font-medium whitespace-nowrap ${
        compact ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-[11px]"
      } ${colorClass}`}
    >
      <Icon size={compact ? 10 : 11} aria-hidden="true" />
      <span>{meta?.label ?? tag}</span>
    </span>
  );
}

export function ActivityTagList({
  tags,
  compact = false,
  className = "",
}: Readonly<{
  tags: string[];
  compact?: boolean;
  className?: string;
}>) {
  if (tags.length === 0) return null;
  return (
    <div
      className={`flex flex-wrap items-center gap-1.5 ${className}`.trim()}
      aria-label="Current mood and activity"
    >
      {tags.map((tag) => (
        <ActivityTagBadge key={tag} tag={tag} compact={compact} />
      ))}
    </div>
  );
}

export function ActivityTagSelector({
  selected,
  onToggle,
  max = MAX_ACTIVITY_TAGS,
  compact = false,
}: Readonly<{
  selected: string[];
  onToggle: (tag: ActivityMoodTag) => void;
  max?: number;
  compact?: boolean;
}>) {
  const selectedKeys = new Set(selected.map((s) => s.toLowerCase()));
  const atLimit = selected.length >= max;

  return (
    <div
      className="flex flex-wrap items-center gap-1.5"
      role="group"
      aria-label="Select current mood or activity tags"
    >
      {ACTIVITY_MOOD_OPTIONS.map((option) => {
        const isSelected = selectedKeys.has(option.value.toLowerCase());
        const disabled = !isSelected && atLimit;
        const Icon = option.icon;

        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={isSelected}
            disabled={disabled}
            onClick={() => onToggle(option.value)}
            className={`inline-flex items-center gap-1.5 rounded-lg border font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              compact ? "px-2.5 py-1 text-[11px]" : "px-2.5 py-1.5 text-xs"
            } ${
              isSelected
                ? option.selectedClass
                : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-800"
            }`}
          >
            <Icon size={compact ? 11 : 12} aria-hidden="true" />
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
