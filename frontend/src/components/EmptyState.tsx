import type { ReactNode } from "react";

interface EmptyStateProps {
  title: string;
  description: string;
  action?: ReactNode;
}

export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div className="rounded-[12px] border border-hairline bg-cream-soft px-6 py-10 text-center">
      <p className="font-serif text-[20px] text-ink">{title}</p>
      <p className="mx-auto mt-2 max-w-md text-[14px] leading-relaxed text-ink-secondary">
        {description}
      </p>
      {action ? <div className="mt-5 flex justify-center">{action}</div> : null}
    </div>
  );
}
