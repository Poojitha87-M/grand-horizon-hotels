import { useCallback, useEffect, useState, type FormEvent } from "react";
import { LogOut, RefreshCw, Trash2 } from "lucide-react";
import { api, ApiClientError } from "../lib/api";
import { addDaysIso, formatCurrency, labelFromSlug } from "../lib/format";
import type {
  AdminOverview,
  AdminProfile,
  EscalationTicket,
  Facility,
  GuestServiceRequest,
  Reservation,
  Room,
  RoomBlock,
} from "../types";
import { StatusBadge } from "../components/StatusBadge";
import { EmptyState } from "../components/EmptyState";

interface AdminDashboardPageProps {
  token: string;
  admin: AdminProfile;
  onLogout: () => void;
}

type TabKey = "reservations" | "rooms" | "services" | "escalations" | "facilities";

export function AdminDashboardPage({ token, admin, onLogout }: AdminDashboardPageProps) {
  const [tab, setTab] = useState<TabKey>("reservations");
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [blocks, setBlocks] = useState<RoomBlock[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [services, setServices] = useState<GuestServiceRequest[]>([]);
  const [escalations, setEscalations] = useState<EscalationTicket[]>([]);
  const [facilities, setFacilities] = useState<Facility[]>([]);

  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Room rate edits
  const [roomEdits, setRoomEdits] = useState<Record<number, { rateInr: string; units: string }>>({});

  // Block form
  const [blockRoomId, setBlockRoomId] = useState<number>(0);
  const [blockDate, setBlockDate] = useState(addDaysIso(7));
  const [blockUnits, setBlockUnits] = useState("1");
  const [blockRateInr, setBlockRateInr] = useState("");
  const [blockNote, setBlockNote] = useState("");

  // Facility inline edits
  const [facEdits, setFacEdits] = useState<Record<number, { hours: string; location: string }>>({});

  const flashNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((curr) => (curr === msg ? null : curr)), 4000);
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ov, rm, bl, rs, sv, es, fc] = await Promise.all([
        api.adminOverview(token),
        api.adminRooms(token),
        api.adminBlocks(token),
        api.adminReservations(token),
        api.adminServices(token),
        api.adminEscalations(token),
        api.adminFacilities(token),
      ]);
      setOverview(ov);
      setRooms(rm);
      setBlocks(bl);
      setReservations(rs);
      setServices(sv);
      setEscalations(es);
      setFacilities(fc);
      setRoomEdits(
        Object.fromEntries(
          rm.map((r) => [r.id, { rateInr: String(r.base_rate_inr), units: String(r.total_units) }])
        )
      );
      setFacEdits(
        Object.fromEntries(fc.map((f) => [f.id, { hours: f.hours, location: f.location }]))
      );
      if (rm.length && !blockRoomId) setBlockRoomId(rm[0].id);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load admin data.");
    } finally {
      setLoading(false);
    }
  }, [token, blockRoomId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleReservationStatus = async (id: number, status: Reservation["status"]) => {
    setError(null);
    try {
      await api.adminUpdateReservation(token, id, status);
      flashNotice(`Reservation updated to ${labelFromSlug(status)}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not update reservation.");
    }
  };

  const handleSaveRoom = async (roomId: number) => {
    const draft = roomEdits[roomId];
    if (!draft) return;
    setError(null);
    const rateCents = Math.round(Number(draft.rateInr) * 100);
    const units = Number(draft.units);
    if (!Number.isFinite(rateCents) || rateCents < 100000) {
      setError("Nightly rate must be at least ₹1,000.");
      return;
    }
    try {
      await api.adminUpdateRoom(token, roomId, { base_rate_cents: rateCents, total_units: units });
      flashNotice("Room rate and inventory saved to database.");
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not update room.");
    }
  };

  const handleUpsertBlock = async (e: FormEvent) => {
    e.preventDefault();
    if (!blockRoomId) return;
    setError(null);
    try {
      await api.adminUpsertBlock(token, blockRoomId, {
        date: blockDate,
        blocked_units: Number(blockUnits),
        override_rate_cents: blockRateInr.trim() ? Math.round(Number(blockRateInr) * 100) : null,
        note: blockNote,
      });
      setBlockNote("");
      setBlockRateInr("");
      flashNotice("Date availability block / rate override saved.");
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not save date block.");
    }
  };

  const handleDeleteBlock = async (blockId: number) => {
    setError(null);
    try {
      await api.adminDeleteBlock(token, blockId);
      flashNotice("Availability block removed.");
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not remove block.");
    }
  };

  const handleServiceStatus = async (id: number, status: GuestServiceRequest["status"]) => {
    setError(null);
    try {
      await api.adminUpdateService(token, id, { status });
      flashNotice(`Service ticket updated to ${labelFromSlug(status)}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not update ticket.");
    }
  };

  const handleEscalationStatus = async (id: number, status: EscalationTicket["status"]) => {
    setError(null);
    try {
      await api.adminUpdateEscalation(token, id, { status, assigned_to: admin.full_name });
      flashNotice(`Escalation updated to ${labelFromSlug(status)}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not update escalation.");
    }
  };

  const handleSaveFacility = async (id: number) => {
    const draft = facEdits[id];
    if (!draft) return;
    setError(null);
    try {
      await api.adminUpdateFacility(token, id, { hours: draft.hours, location: draft.location });
      flashNotice("Facility hours updated in database.");
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not update facility.");
    }
  };

  const tabs: Array<{ key: TabKey; label: string; count?: number }> = [
    { key: "reservations", label: "Reservations", count: overview?.pending_reservations },
    { key: "rooms", label: "Rooms & pricing", count: rooms.length },
    { key: "services", label: "Guest services", count: overview?.open_service_requests },
    { key: "escalations", label: "Escalations", count: overview?.open_escalations },
    { key: "facilities", label: "Facilities", count: facilities.length },
  ];

  return (
    <div className="mx-auto max-w-[1360px] px-6 py-10 space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-hairline pb-5">
        <div>
          <p className="text-[13px] text-ink-muted">Front desk operations</p>
          <h1 className="mt-0.5 font-serif text-[36px] leading-tight text-ink">
            Grand Horizon ledger
          </h1>
          <p className="mt-1 text-[13px] text-ink-secondary">
            Signed in as {admin.full_name} ({admin.email})
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex h-9 items-center gap-2 rounded-[8px] border border-hairline-strong bg-cream-soft px-3 text-[13px] text-ink transition-colors duration-150 hover:bg-cream-deep"
          >
            <RefreshCw size={16} strokeWidth={1.5} />
            Refresh
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex h-9 items-center gap-2 rounded-[8px] border border-hairline-strong bg-cream-soft px-3 text-[13px] text-ink transition-colors duration-150 hover:bg-cream-deep"
          >
            <LogOut size={16} strokeWidth={1.5} />
            Sign out
          </button>
        </div>
      </div>

      {/* Compact stat row — numbers with quiet reference context */}
      {overview ? (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <div className="rounded-[12px] border border-hairline bg-cream-soft p-5">
            <p className="text-[12px] text-ink-muted">Pending reservations</p>
            <p className="mt-2 font-mono text-[30px] font-medium leading-none text-brass-dark tabular-nums">
              {overview.pending_reservations}
            </p>
            <p className="mt-2 text-[12px] text-ink-muted">Awaiting front desk review</p>
          </div>
          <div className="rounded-[12px] border border-hairline bg-cream-soft p-5">
            <p className="text-[12px] text-ink-muted">Confirmed bookings</p>
            <p className="mt-2 font-mono text-[30px] font-medium leading-none text-forest tabular-nums">
              {overview.confirmed_reservations}
            </p>
            <p className="mt-2 text-[12px] text-ink-muted tabular-nums">
              Across {overview.total_inventory_units} total units
            </p>
          </div>
          <div className="rounded-[12px] border border-hairline bg-cream-soft p-5">
            <p className="text-[12px] text-ink-muted">Open service tickets</p>
            <p className="mt-2 font-mono text-[30px] font-medium leading-none text-ink tabular-nums">
              {overview.open_service_requests}
            </p>
            <p className="mt-2 text-[12px] text-ink-muted">Active guest requests</p>
          </div>
          <div className="rounded-[12px] border border-hairline bg-cream-soft p-5">
            <p className="text-[12px] text-ink-muted">Open escalations</p>
            <p className="mt-2 font-mono text-[30px] font-medium leading-none text-ink tabular-nums">
              {overview.open_escalations}
            </p>
            <p className="mt-2 text-[12px] text-ink-muted">Duty manager queue</p>
          </div>
        </div>
      ) : null}

      {notice ? (
        <div className="rounded-[8px] border border-forest/20 bg-forest-tint px-4 py-3 text-[13px] text-forest">
          {notice}
        </div>
      ) : null}
      {error ? (
        <div className="rounded-[8px] border border-danger/25 bg-danger-soft px-4 py-3 text-[13px] text-danger">
          {error}
        </div>
      ) : null}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-hairline pb-3">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`inline-flex h-9 items-center gap-2 rounded-[8px] px-3.5 text-[13px] transition-colors ${
              tab === t.key
                ? "bg-forest text-cream-soft font-medium"
                : "text-ink-secondary hover:bg-cream-deep hover:text-ink"
            }`}
          >
            <span>{t.label}</span>
            {t.count !== undefined ? (
              <span
                className={`font-mono text-[12px] tabular-nums ${
                  tab === t.key ? "text-cream/80" : "text-ink-muted"
                }`}
              >
                {t.count}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="h-64 rounded-[12px] border border-hairline bg-cream-deep/40" />
      ) : null}

      {/* Reservations tab */}
      {!loading && tab === "reservations" ? (
        reservations.length === 0 ? (
          <EmptyState
            title="No reservations yet"
            description="New guest reservation requests from the voice desk or room booking form will appear here."
          />
        ) : (
        <div className="overflow-x-auto rounded-[12px] border border-hairline bg-cream-soft">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-hairline text-[12px] font-medium text-ink-muted">
                <th className="px-4 py-3">Code</th>
                <th className="px-4 py-3">Guest</th>
                <th className="px-4 py-3">Suite</th>
                <th className="px-4 py-3">Dates</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline text-[13px]">
              {reservations.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-4 font-mono text-[12px] text-ink whitespace-nowrap">
                    {r.confirmation_code}
                  </td>
                  <td className="px-4 py-4">
                    <p className="font-medium text-ink">{r.guest_name}</p>
                    <p className="text-[12px] text-ink-muted">{r.guest_email}</p>
                  </td>
                  <td className="px-4 py-4 text-ink">{r.room_name}</td>
                  <td className="px-4 py-4 font-mono text-[12px] text-ink-secondary whitespace-nowrap tabular-nums">
                    {r.check_in} → {r.check_out}
                  </td>
                  <td className="px-4 py-4 text-right font-mono text-ink tabular-nums">
                    {formatCurrency(r.total_inr)}
                  </td>
                  <td className="px-4 py-4">
                    <StatusBadge status={r.status} />
                  </td>
                  <td className="px-4 py-4 text-right">
                    <select
                      aria-label={`Update status for ${r.confirmation_code}`}
                      value={r.status}
                      onChange={(e) =>
                        void handleReservationStatus(r.id, e.target.value as Reservation["status"])
                      }
                      className="h-9 rounded-[8px] border border-hairline-strong bg-cream px-2 text-[12px] text-ink"
                    >
                      <option value="pending_review">Pending review</option>
                      <option value="confirmed">Confirm</option>
                      <option value="declined">Decline</option>
                      <option value="cancelled">Cancel</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        )
      ) : null}

      {/* Rooms & Pricing tab */}
      {!loading && tab === "rooms" ? (
        <div className="space-y-8">
          <div className="overflow-x-auto rounded-[12px] border border-hairline bg-cream-soft">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-hairline text-[12px] font-medium text-ink-muted">
                  <th className="px-4 py-3">Suite</th>
                  <th className="px-4 py-3">Capacity</th>
                  <th className="px-4 py-3">Nightly rate (INR ₹)</th>
                  <th className="px-4 py-3">Total units</th>
                  <th className="px-4 py-3 text-right">Save</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline text-[13px]">
                {rooms.map((room) => {
                  const draft = roomEdits[room.id] || {
                    rateInr: String(room.base_rate_inr),
                    units: String(room.total_units),
                  };
                  return (
                    <tr key={room.id}>
                      <td className="px-4 py-4">
                        <p className="font-medium text-ink">{room.name}</p>
                        <p className="font-mono text-[12px] text-ink-muted">{room.slug}</p>
                      </td>
                      <td className="px-4 py-4 text-ink-secondary tabular-nums">
                        {room.max_guests} guests · {room.size_sqm} sqm
                      </td>
                      <td className="px-4 py-4">
                        <input
                          type="number"
                          min={1000}
                          step={500}
                          value={draft.rateInr}
                          onChange={(e) =>
                            setRoomEdits((prev) => ({
                              ...prev,
                              [room.id]: { ...draft, rateInr: e.target.value },
                            }))
                          }
                          className="h-9 w-32 rounded-[8px] border border-hairline-strong bg-cream px-3 font-mono text-[13px] tabular-nums"
                        />
                      </td>
                      <td className="px-4 py-4">
                        <input
                          type="number"
                          min={0}
                          max={50}
                          value={draft.units}
                          onChange={(e) =>
                            setRoomEdits((prev) => ({
                              ...prev,
                              [room.id]: { ...draft, units: e.target.value },
                            }))
                          }
                          className="h-9 w-20 rounded-[8px] border border-hairline-strong bg-cream px-3 font-mono text-[13px] tabular-nums"
                        />
                      </td>
                      <td className="px-4 py-4 text-right">
                        <button
                          type="button"
                          onClick={() => void handleSaveRoom(room.id)}
                          className="h-9 rounded-[8px] bg-forest px-4 text-[12px] font-medium text-cream-soft transition-colors duration-150 hover:bg-forest-dark"
                        >
                          Save
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Date-specific blocks & seasonal overrides */}
          <div className="rounded-[12px] border border-hairline bg-cream-soft p-6 space-y-5">
            <div>
              <h2 className="font-serif text-[22px] text-ink">
                Date blocks &amp; seasonal rate overrides
              </h2>
              <p className="text-[13px] text-ink-secondary">
                Overrides immediately change live availability and Alex&apos;s tool quotes.
              </p>
            </div>

            <form
              onSubmit={handleUpsertBlock}
              className="grid gap-3 md:grid-cols-[1.2fr_1fr_92px_124px_1.2fr_auto] items-end"
            >
              <div>
                <label className="block text-[12px] text-ink-muted">Room</label>
                <select
                  value={blockRoomId}
                  onChange={(e) => setBlockRoomId(Number(e.target.value))}
                  className="mt-1 h-9 w-full rounded-[8px] border border-hairline-strong bg-cream px-2 text-[13px]"
                >
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[12px] text-ink-muted">Date</label>
                <input
                  type="date"
                  required
                  value={blockDate}
                  onChange={(e) => setBlockDate(e.target.value)}
                  className="mt-1 h-9 w-full rounded-[8px] border border-hairline-strong bg-cream px-2 font-mono text-[12px]"
                />
              </div>
              <div>
                <label className="block text-[12px] text-ink-muted">Blocked</label>
                <input
                  type="number"
                  min={0}
                  max={20}
                  required
                  value={blockUnits}
                  onChange={(e) => setBlockUnits(e.target.value)}
                  className="mt-1 h-9 w-full rounded-[8px] border border-hairline-strong bg-cream px-2 font-mono text-[13px]"
                />
              </div>
              <div>
                <label className="block text-[12px] text-ink-muted">Rate override (₹)</label>
                <input
                  type="number"
                  min={1000}
                  step={500}
                  placeholder="Optional"
                  value={blockRateInr}
                  onChange={(e) => setBlockRateInr(e.target.value)}
                  className="mt-1 h-9 w-full rounded-[8px] border border-hairline-strong bg-cream px-2 font-mono text-[13px]"
                />
              </div>
              <div>
                <label className="block text-[12px] text-ink-muted">Note</label>
                <input
                  type="text"
                  placeholder="Maintenance / event"
                  value={blockNote}
                  onChange={(e) => setBlockNote(e.target.value)}
                  className="mt-1 h-9 w-full rounded-[8px] border border-hairline-strong bg-cream px-3 text-[13px]"
                />
              </div>
              <button
                type="submit"
                className="h-9 rounded-[8px] bg-forest px-4 text-[12px] font-medium text-cream-soft transition-colors duration-150 hover:bg-forest-dark"
              >
                Apply
              </button>
            </form>

            {blocks.length > 0 ? (
              <div className="divide-y divide-hairline border-t border-hairline">
                {blocks.map((b) => (
                  <div key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-[13px]">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="font-mono text-[12px] text-ink">{b.date}</span>
                      <span className="font-medium text-ink">{b.room_name}</span>
                      <span className="text-ink-secondary">
                        {b.blocked_units} unit(s) blocked
                      </span>
                      {b.override_rate_cents ? (
                        <span className="font-mono text-brass-dark tabular-nums">
                          {formatCurrency(b.override_rate_cents / 100)}/night
                        </span>
                      ) : null}
                      {b.note ? <span className="text-ink-muted">· {b.note}</span> : null}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteBlock(b.id)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] text-ink-muted transition-colors duration-150 hover:text-danger"
                      aria-label={`Remove block ${b.id}`}
                    >
                      <Trash2 size={16} strokeWidth={1.5} />
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Guest Services tab */}
      {!loading && tab === "services" ? (
        services.length === 0 ? (
          <EmptyState
            title="No guest service tickets"
            description="Room service, housekeeping, maintenance, and transport tickets will appear here once submitted."
          />
        ) : (
        <div className="overflow-x-auto rounded-[12px] border border-hairline bg-cream-soft">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-hairline text-[12px] font-medium text-ink-muted">
                <th className="px-4 py-3">Ticket</th>
                <th className="px-4 py-3">Room / Guest</th>
                <th className="px-4 py-3">Department</th>
                <th className="px-4 py-3">Details</th>
                <th className="px-4 py-3">Priority</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Update</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline text-[13px]">
              {services.map((s) => (
                <tr key={s.id} className="align-top">
                  <td className="px-4 py-4 font-mono text-[12px] whitespace-nowrap">
                    {s.ticket_code}
                  </td>
                  <td className="px-4 py-4">
                    <p className="font-mono font-medium text-ink">Room {s.room_number}</p>
                    <p className="text-[12px] text-ink-muted">{s.guest_name}</p>
                  </td>
                  <td className="px-4 py-4 text-ink-secondary">{labelFromSlug(s.category)}</td>
                  <td className="px-4 py-4 text-ink max-w-sm">{s.details}</td>
                  <td className="px-4 py-4">
                    <StatusBadge status={s.priority} />
                  </td>
                  <td className="px-4 py-4">
                    <StatusBadge status={s.status} />
                  </td>
                  <td className="px-4 py-4 text-right">
                    <select
                      aria-label={`Update ticket ${s.ticket_code}`}
                      value={s.status}
                      onChange={(e) =>
                        void handleServiceStatus(s.id, e.target.value as GuestServiceRequest["status"])
                      }
                      className="h-9 rounded-[8px] border border-hairline-strong bg-cream px-2 text-[12px]"
                    >
                      <option value="open">Open</option>
                      <option value="in_progress">In progress</option>
                      <option value="completed">Completed</option>
                      <option value="cancelled">Cancelled</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        )
      ) : null}

      {/* Human Escalations tab */}
      {!loading && tab === "escalations" ? (
        escalations.length === 0 ? (
          <EmptyState
            title="No open escalations"
            description="Requests escalated to the duty manager or human receptionist appear here."
          />
        ) : (
        <div className="space-y-3">
          {escalations.map((esc) => (
            <div
              key={esc.id}
              className="flex flex-wrap items-start justify-between gap-4 rounded-[12px] border border-hairline border-l-2 border-l-brass bg-cream-soft p-5"
            >
              <div className="max-w-2xl space-y-2">
                <div className="flex items-center gap-3">
                  <span className="font-mono text-[12px] text-forest">{esc.escalation_code}</span>
                  <StatusBadge status={esc.status} />
                </div>
                <p className="font-medium text-ink">{esc.reason}</p>
                <p className="text-[13px] leading-relaxed text-ink-secondary">{esc.summary}</p>
                <p className="text-[12px] text-ink-muted">
                  {esc.guest_name}
                  {esc.guest_contact ? ` · ${esc.guest_contact}` : ""} · Assigned to{" "}
                  {esc.assigned_to}
                </p>
              </div>
              <select
                aria-label={`Update escalation ${esc.escalation_code}`}
                value={esc.status}
                onChange={(e) =>
                  void handleEscalationStatus(esc.id, e.target.value as EscalationTicket["status"])
                }
                className="h-9 rounded-[8px] border border-hairline-strong bg-cream px-3 text-[12px]"
              >
                <option value="open">Open</option>
                <option value="assigned">Assigned</option>
                <option value="resolved">Resolved</option>
              </select>
            </div>
          ))}
        </div>
        )
      ) : null}

      {/* Facilities tab */}
      {!loading && tab === "facilities" ? (
        <div className="overflow-x-auto rounded-[12px] border border-hairline bg-cream-soft">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-hairline text-[12px] font-medium text-ink-muted">
                <th className="px-4 py-3">Facility</th>
                <th className="px-4 py-3">Hours</th>
                <th className="px-4 py-3">Location</th>
                <th className="px-4 py-3 text-right">Save</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline text-[13px]">
              {facilities.map((fac) => {
                const draft = facEdits[fac.id] || { hours: fac.hours, location: fac.location };
                return (
                  <tr key={fac.id}>
                    <td className="px-4 py-4">
                      <p className="font-medium text-ink">{fac.name}</p>
                      <p className="text-[12px] text-ink-muted">{labelFromSlug(fac.category)}</p>
                    </td>
                    <td className="px-4 py-4">
                      <input
                        type="text"
                        value={draft.hours}
                        onChange={(e) =>
                          setFacEdits((prev) => ({
                            ...prev,
                            [fac.id]: { ...draft, hours: e.target.value },
                          }))
                        }
                        className="h-9 w-full min-w-[220px] rounded-[8px] border border-hairline-strong bg-cream px-3 text-[13px]"
                      />
                    </td>
                    <td className="px-4 py-4">
                      <input
                        type="text"
                        value={draft.location}
                        onChange={(e) =>
                          setFacEdits((prev) => ({
                            ...prev,
                            [fac.id]: { ...draft, location: e.target.value },
                          }))
                        }
                        className="h-9 w-full min-w-[180px] rounded-[8px] border border-hairline-strong bg-cream px-3 text-[13px]"
                      />
                    </td>
                    <td className="px-4 py-4 text-right">
                      <button
                        type="button"
                        onClick={() => void handleSaveFacility(fac.id)}
                        className="h-9 rounded-[8px] bg-forest px-4 text-[12px] font-medium text-cream-soft transition-colors duration-150 hover:bg-forest-dark"
                      >
                        Save
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
