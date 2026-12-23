import { labelFromSlug } from "../lib/format";

interface StatusBadgeProps {
  status: string;
}

const STYLE_MAP: Record<string, string> = {
  confirmed: "bg-forest-tint text-forest border-forest/20",
  completed: "bg-forest-tint text-forest border-forest/20",
  resolved: "bg-forest-tint text-forest border-forest/20",
  ok: "bg-forest-tint text-forest border-forest/20",
  pending_review: "bg-brass-soft text-brass-dark border-brass/30",
  awaiting_confirmation: "bg-brass-soft text-brass-dark border-brass/30",
  in_progress: "bg-brass-soft text-brass-dark border-brass/30",
  assigned: "bg-brass-soft text-brass-dark border-brass/30",
  open: "bg-cream-deep text-ink-secondary border-hairline-strong",
  escalated: "bg-danger-soft text-danger border-danger/20",
  declined: "bg-danger-soft text-danger border-danger/20",
  cancelled: "bg-cream-deep text-ink-muted border-hairline",
  error: "bg-danger-soft text-danger border-danger/20",
  urgent: "bg-danger-soft text-danger border-danger/20",
  high: "bg-brass-soft text-brass-dark border-brass/30",
  normal: "bg-cream-deep text-ink-secondary border-hairline",
};

const DOT_MAP: Record<string, string> = {
  confirmed: "bg-forest",
  completed: "bg-forest",
  resolved: "bg-forest",
  ok: "bg-forest",
  pending_review: "bg-brass",
  awaiting_confirmation: "bg-brass",
  in_progress: "bg-brass",
  assigned: "bg-brass",
  escalated: "bg-danger",
  declined: "bg-danger",
  error: "bg-danger",
  urgent: "bg-danger",
  high: "bg-brass",
};

export function StatusBadge({ status }: StatusBadgeProps) {
  const tone = STYLE_MAP[status] || "bg-cream-deep text-ink-secondary border-hairline";
  const dot = DOT_MAP[status] || "bg-ink-muted";
  return (
    <span
      className={`inline-flex items-center gap-2 rounded-[6px] border px-2 py-1 text-[12px] font-medium leading-none whitespace-nowrap ${tone}`}
    >
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} />
      {labelFromSlug(status)}
    </span>
  );
}
