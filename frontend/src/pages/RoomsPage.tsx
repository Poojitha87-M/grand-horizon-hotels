import { useEffect, useState, type FormEvent } from "react";
import { api, ApiClientError } from "../lib/api";
import { addDaysIso } from "../lib/format";
import type { AvailabilityResponse, Room } from "../types";
import { RoomCard } from "../components/RoomCard";
import { ReservationModal } from "../components/ReservationModal";
import { EmptyState } from "../components/EmptyState";

export function RoomsPage() {
  const [rooms, setRooms] = useState<Room[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [checkIn, setCheckIn] = useState(addDaysIso(3));
  const [checkOut, setCheckOut] = useState(addDaysIso(5));
  const [guests, setGuests] = useState(2);
  const [availability, setAvailability] = useState<AvailabilityResponse | null>(null);
  const [checking, setChecking] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [selectedSlug, setSelectedSlug] = useState<string | undefined>(undefined);

  useEffect(() => {
    setLoading(true);
    api
      .listRooms()
      .then(setRooms)
      .catch((err) => setError(err instanceof ApiClientError ? err.message : "Failed to load rooms."))
      .finally(() => setLoading(false));
  }, []);

  const handleCheck = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (checkOut <= checkIn) {
      setError("Check-out date must be after check-in date.");
      return;
    }
    setChecking(true);
    try {
      const res = await api.checkAvailability({ check_in: checkIn, check_out: checkOut, guests });
      setAvailability(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Availability check failed.");
    } finally {
      setChecking(false);
    }
  };

  const availBySlug = new Map(availability?.rooms.map((r) => [r.slug, r]) || []);

  return (
    <div className="mx-auto max-w-[1360px] px-6 py-12 space-y-10">
      <div className="max-w-2xl">
        <h1 className="font-serif text-[40px] leading-tight text-ink">Rooms &amp; availability</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-ink-secondary">
          Select travel dates to verify live suite availability and nightly pricing including
          occupancy tax from the hotel database.
        </p>
      </div>

      {/* Availability lookup bar */}
      <form
        onSubmit={handleCheck}
        className="rounded-[12px] border border-hairline bg-cream-soft p-5 grid gap-4 md:grid-cols-[1fr_1fr_160px_auto] items-end"
      >
        <div>
          <label className="block text-[13px] font-medium text-ink">Check-in</label>
          <input
            type="date"
            min={addDaysIso(0)}
            required
            value={checkIn}
            onChange={(e) => setCheckIn(e.target.value)}
            className="mt-1.5 h-10 w-full rounded-[8px] border border-hairline-strong bg-cream px-3 font-mono text-[13px] text-ink"
          />
        </div>
        <div>
          <label className="block text-[13px] font-medium text-ink">Check-out</label>
          <input
            type="date"
            min={addDaysIso(1)}
            required
            value={checkOut}
            onChange={(e) => setCheckOut(e.target.value)}
            className="mt-1.5 h-10 w-full rounded-[8px] border border-hairline-strong bg-cream px-3 font-mono text-[13px] text-ink"
          />
        </div>
        <div>
          <label className="block text-[13px] font-medium text-ink">Guests</label>
          <select
            value={guests}
            onChange={(e) => setGuests(Number(e.target.value))}
            className="mt-1.5 h-10 w-full rounded-[8px] border border-hairline-strong bg-cream px-3 font-mono text-[13px] text-ink"
          >
            {[1, 2, 3, 4].map((n) => (
              <option key={n} value={n}>
                {n} guest{n > 1 ? "s" : ""}
              </option>
            ))}
          </select>
        </div>
        <button
          type="submit"
          disabled={checking}
          className="h-10 rounded-[8px] bg-forest px-5 text-[14px] font-medium text-cream-soft hover:bg-forest-dark disabled:opacity-60"
        >
          {checking ? "Checking..." : "Check availability"}
        </button>
      </form>

      {error ? (
        <div className="rounded-[8px] border border-[#842d24]/25 bg-[#f4e4e2] px-4 py-3 text-[13px] text-[#842d24]">
          {error}
        </div>
      ) : null}

      {availability ? (
        <p className="text-[13px] text-ink-secondary font-mono tabular-nums">
          Showing live inventory for {availability.check_in} to {availability.check_out} (
          {availability.nights} night{availability.nights > 1 ? "s" : ""}, {availability.guests}{" "}
          guest{availability.guests > 1 ? "s" : ""}, {Math.round(availability.tax_rate * 100)}% tax)
        </p>
      ) : null}

      {loading ? (
        <div className="grid gap-6 md:grid-cols-2">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-[420px] rounded-[12px] border border-hairline bg-cream-deep/50" />
          ))}
        </div>
      ) : rooms.length === 0 ? (
        <EmptyState
          title="No rooms available"
          description="The room catalog is currently empty. Check that the backend server has seeded the database."
        />
      ) : (
        <div className="grid gap-6 md:grid-cols-2">
          {rooms
            .filter((r) => (!availability ? true : availBySlug.has(r.slug)))
            .map((room) => {
              const quote = availBySlug.get(room.slug);
              return (
                <RoomCard
                  key={room.id}
                  room={room}
                  availableUnits={quote?.available_units}
                  stayTotalUsd={quote?.total_usd}
                  nights={quote?.nights}
                  onReserve={(r) => {
                    setSelectedSlug(r.slug);
                    setModalOpen(true);
                  }}
                />
              );
            })}
        </div>
      )}

      <ReservationModal
        open={modalOpen}
        rooms={rooms}
        initialRoomSlug={selectedSlug}
        initialCheckIn={checkIn}
        initialCheckOut={checkOut}
        initialGuests={guests}
        onClose={() => setModalOpen(false)}
      />
    </div>
  );
}
