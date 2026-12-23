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
  escalated: "bg-[#f4e4e2] text-[#842d24] border-[#842d24]/20",
  declined: "bg-[#f4e4e2] text-[#842d24] border-[#842d24]/20",
  cancelled: "bg-cream-deep text-ink-muted border-hairline",
  error: "bg-[#f4e4e2] text-[#842d24] border-[#842d24]/20",
  urgent: "bg-[#f4e4e2] text-[#842d24] border-[#842d24]/20",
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
  escalated: "bg-[#842d24]",
  declined: "bg-[#842d24]",
  error: "bg-[#842d24]",
  urgent: "bg-[#842d24]",
  high: "bg-brass",
};

export function StatusBadge({ status }: StatusBadgeProps) {
  const tone = STYLE_MAP[status] || "bg-cream-deep text-ink-secondary border-hairline";
  const dot = DOT_MAP[status] || "bg-ink-muted";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[6px] border px-2 py-0.5 text-[12px] font-medium whitespace-nowrap ${tone}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
      {labelFromSlug(status)}
    </span>
  );
}
