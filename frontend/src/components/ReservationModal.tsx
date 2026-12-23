import { useEffect, useState, type FormEvent } from "react";
import { X, CheckCircle2 } from "lucide-react";
import { api, ApiClientError } from "../lib/api";
import { addDaysIso, formatCurrency } from "../lib/format";
import type { Reservation, Room } from "../types";

interface ReservationModalProps {
  open: boolean;
  rooms: Room[];
  initialRoomSlug?: string;
  initialCheckIn?: string;
  initialCheckOut?: string;
  initialGuests?: number;
  onClose: () => void;
  onCreated?: (res: Reservation) => void;
}

export function ReservationModal({
  open,
  rooms,
  initialRoomSlug,
  initialCheckIn,
  initialCheckOut,
  initialGuests = 2,
  onClose,
  onCreated,
}: ReservationModalProps) {
  const defaultRoomSlug = rooms[0]?.slug || "horizon-ocean-suite";
  const [roomSlug, setRoomSlug] = useState(initialRoomSlug || defaultRoomSlug);
  const [checkIn, setCheckIn] = useState(initialCheckIn || addDaysIso(3));
  const [checkOut, setCheckOut] = useState(initialCheckOut || addDaysIso(5));
  const [numGuests, setNumGuests] = useState(initialGuests);
  const [guestName, setGuestName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [specialRequests, setSpecialRequests] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<Reservation | null>(null);

  useEffect(() => {
    if (!open) return;
    setRoomSlug(initialRoomSlug || defaultRoomSlug);
    setCheckIn(initialCheckIn || addDaysIso(3));
    setCheckOut(initialCheckOut || addDaysIso(5));
    setNumGuests(initialGuests);
    setError(null);
    setCreated(null);
  }, [open, initialRoomSlug, initialCheckIn, initialCheckOut, initialGuests, defaultRoomSlug]);

  if (!open) return null;

  const selectedRoom = rooms.find((r) => r.slug === roomSlug) || rooms[0];

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (checkOut <= checkIn) {
      setError("Check-out date must be after check-in date.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.createReservation({
        room_slug: roomSlug,
        guest_name: guestName,
        guest_email: guestEmail,
        guest_phone: guestPhone,
        check_in: checkIn,
        check_out: checkOut,
        num_guests: Number(numGuests),
        special_requests: specialRequests,
        source: "web_form",
      });
      setCreated(res);
      onCreated?.(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not submit reservation request.");
    } finally {
      setSubmitting(false);
    }
  };

  const resetAndClose = () => {
    setCreated(null);
    setError(null);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4">
      <div
        className="w-full max-w-[540px] max-h-[90vh] overflow-y-auto rounded-[16px] border border-hairline bg-cream-soft p-6 shadow-xl"
        role="dialog"
        aria-label="Request a reservation"
      >
        <div className="flex items-start justify-between gap-4 border-b border-hairline pb-4">
          <div>
            <h2 className="font-serif text-[26px] leading-tight text-ink">
              {created ? "Request received" : "Reservation request"}
            </h2>
            <p className="mt-1 text-[13px] text-ink-secondary">
              {created
                ? "Our front desk reviews each request before final confirmation."
                : "Submit directly to the Grand Horizon ledger."}
            </p>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] border border-hairline text-ink-secondary hover:text-ink"
            aria-label="Close modal"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        {created ? (
          <div className="mt-6 space-y-5">
            <div className="flex items-start gap-3 rounded-[12px] border border-forest/20 bg-forest-tint p-4">
              <CheckCircle2 size={20} strokeWidth={1.5} className="text-forest shrink-0 mt-0.5" />
              <div className="text-[14px] text-ink">
                <p className="font-medium">
                  Confirmation code:{" "}
                  <span className="font-mono text-forest">{created.confirmation_code}</span>
                </p>
                <p className="mt-1 text-ink-secondary">
                  {created.room_name} from {created.check_in} to {created.check_out} ({created.nights}{" "}
                  nights) — estimated total{" "}
                  <span className="font-mono font-medium tabular-nums">
                    {formatCurrency(created.total_inr)}
                  </span>{" "}
                  including taxes.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={resetAndClose}
              className="h-10 w-full rounded-[8px] bg-forest text-[14px] font-medium text-cream-soft hover:bg-forest-dark"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            {error ? (
              <div className="rounded-[8px] border border-danger/25 bg-danger-soft px-4 py-3 text-[13px] text-danger">
                {error}
              </div>
            ) : null}

            <div>
              <label className="block text-[13px] font-medium text-ink">Suite type</label>
              <select
                value={roomSlug}
                onChange={(e) => setRoomSlug(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-[8px] border border-hairline-strong bg-cream px-3 text-[14px] text-ink"
              >
                {rooms.map((r) => (
                  <option key={r.slug} value={r.slug}>
                    {r.name} — {formatCurrency(r.base_rate_inr)}/night (max {r.max_guests})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-[13px] font-medium text-ink">Check-in</label>
                <input
                  type="date"
                  required
                  min={addDaysIso(0)}
                  value={checkIn}
                  onChange={(e) => setCheckIn(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-[8px] border border-hairline-strong bg-cream px-3 font-mono text-[13px] text-ink"
                />
              </div>
              <div>
                <label className="block text-[13px] font-medium text-ink">Check-out</label>
                <input
                  type="date"
                  required
                  min={addDaysIso(1)}
                  value={checkOut}
                  onChange={(e) => setCheckOut(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-[8px] border border-hairline-strong bg-cream px-3 font-mono text-[13px] text-ink"
                />
              </div>
              <div>
                <label className="block text-[13px] font-medium text-ink">Guests</label>
                <input
                  type="number"
                  required
                  min={1}
                  max={selectedRoom?.max_guests || 4}
                  value={numGuests}
                  onChange={(e) => setNumGuests(Number(e.target.value))}
                  className="mt-1.5 h-10 w-full rounded-[8px] border border-hairline-strong bg-cream px-3 font-mono text-[13px] text-ink tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-[13px] font-medium text-ink">Guest full name</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  placeholder="Elena Rostova"
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-[8px] border border-hairline-strong bg-cream px-3 text-[14px] text-ink"
                />
              </div>
              <div>
                <label className="block text-[13px] font-medium text-ink">Email address</label>
                <input
                  type="email"
                  required
                  placeholder="elena@example.com"
                  value={guestEmail}
                  onChange={(e) => setGuestEmail(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-[8px] border border-hairline-strong bg-cream px-3 text-[14px] text-ink"
                />
              </div>
            </div>

            <div>
              <label className="block text-[13px] font-medium text-ink">Phone (optional)</label>
              <input
                type="tel"
                placeholder="+1 (415) 555-0142"
                value={guestPhone}
                onChange={(e) => setGuestPhone(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-[8px] border border-hairline-strong bg-cream px-3 text-[14px] text-ink"
              />
            </div>

            <div>
              <label className="block text-[13px] font-medium text-ink">
                Special requests (optional)
              </label>
              <textarea
                rows={2}
                placeholder="Floor preference, arrival time, dietary notes"
                value={specialRequests}
                onChange={(e) => setSpecialRequests(e.target.value)}
                className="mt-1.5 w-full rounded-[8px] border border-hairline-strong bg-cream px-3 py-2 text-[14px] text-ink"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={resetAndClose}
                className="h-10 rounded-[8px] border border-hairline-strong bg-cream px-4 text-[13px] font-medium text-ink hover:bg-cream-deep"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="h-10 rounded-[8px] bg-forest px-5 text-[13px] font-medium text-cream-soft hover:bg-forest-dark disabled:opacity-60"
              >
                {submitting ? "Submitting" : "Submit reservation request"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
