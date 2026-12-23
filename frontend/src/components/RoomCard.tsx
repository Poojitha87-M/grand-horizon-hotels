import { Users, Maximize2, Eye } from "lucide-react";
import type { Room } from "../types";
import { formatCurrency, pluralize } from "../lib/format";

interface RoomCardProps {
  room: Room;
  availableUnits?: number;
  stayTotalUsd?: number;
  nights?: number;
  onReserve: (room: Room) => void;
}

export function RoomCard({
  room,
  availableUnits,
  stayTotalUsd,
  nights,
  onReserve,
}: RoomCardProps) {
  const soldOut = availableUnits !== undefined && availableUnits <= 0;

  return (
    <article className="flex flex-col overflow-hidden rounded-[12px] border border-hairline bg-cream-soft transition-colors duration-150 hover:border-hairline-strong">
      <div className="aspect-[4/3] w-full overflow-hidden bg-cream-deep">
        <img
          src={room.image_url}
          alt={room.name}
          className="h-full w-full object-cover"
          loading="lazy"
        />
      </div>

      <div className="flex flex-1 flex-col p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[12px] text-ink-muted">{room.category}</p>
            <h3 className="mt-1 font-serif text-[24px] leading-tight text-ink">{room.name}</h3>
          </div>
          <div className="shrink-0 text-right">
            <p className="font-mono text-[18px] font-medium text-ink tabular-nums">
              {formatCurrency(room.base_rate_usd)}
            </p>
            <p className="text-[12px] text-ink-muted">per night</p>
          </div>
        </div>

        <p className="mt-3 text-[14px] leading-relaxed text-ink-secondary">{room.short_summary}</p>

        <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 border-y border-hairline py-3 text-[12px] text-ink-secondary">
          <span className="inline-flex items-center gap-2">
            <Users size={14} strokeWidth={1.5} className="text-ink-muted" />
            Up to {room.max_guests}
          </span>
          <span className="inline-flex items-center gap-2 tabular-nums">
            <Maximize2 size={14} strokeWidth={1.5} className="text-ink-muted" />
            {room.size_sqm} sqm
          </span>
          <span className="inline-flex items-center gap-2">
            <Eye size={14} strokeWidth={1.5} className="text-ink-muted" />
            {room.view_type}
          </span>
        </div>

        <div className="mt-auto flex items-end justify-between gap-4 pt-5">
          <div>
            {availableUnits !== undefined ? (
              <p className={`text-[12px] font-medium ${soldOut ? "text-danger" : "text-forest"}`}>
                {soldOut
                  ? "Sold out for selected dates"
                  : `${availableUnits} ${pluralize(availableUnits, "suite")} available`}
              </p>
            ) : (
              <p className="text-[12px] text-ink-muted">{room.bed_config}</p>
            )}
            {stayTotalUsd !== undefined && nights !== undefined ? (
              <p className="mt-1 font-mono text-[12px] text-ink-secondary tabular-nums">
                {formatCurrency(stayTotalUsd)} total ({nights} {pluralize(nights, "night")} incl. tax)
              </p>
            ) : null}
          </div>

          <button
            type="button"
            disabled={soldOut}
            onClick={() => onReserve(room)}
            className="inline-flex h-10 shrink-0 items-center rounded-[8px] bg-forest px-4 text-[13px] font-medium text-cream-soft transition-colors duration-150 hover:bg-forest-dark disabled:cursor-not-allowed disabled:bg-cream-deep disabled:text-ink-muted"
          >
            {soldOut ? "Unavailable" : "Request stay"}
          </button>
        </div>
      </div>
    </article>
  );
}
