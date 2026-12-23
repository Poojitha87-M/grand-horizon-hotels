import { useState, type FormEvent } from "react";
import { api, ApiClientError } from "../lib/api";
import { formatCurrency } from "../lib/format";
import type { Reservation } from "../types";
import { StatusBadge } from "../components/StatusBadge";

export function StatusPage() {
  const [code, setCode] = useState("GH-2026-4102");
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reservation, setReservation] = useState<Reservation | null>(null);

  const handleLookup = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setReservation(null);
    setLoading(true);
    try {
      const res = await api.lookupReservation(code.trim(), email.trim() || undefined);
      setReservation(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not look up reservation.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-[780px] px-6 py-14 space-y-8">
      <div>
        <h1 className="font-serif text-[40px] leading-tight text-ink">Reservation status</h1>
        <p className="mt-2 text-[15px] text-ink-secondary">
          Enter your confirmation code to inspect the current front-desk review status. Try demo
          code <code className="font-mono text-[13px] text-forest">GH-2026-4102</code> or{" "}
          <code className="font-mono text-[13px] text-forest">GH-2026-4118</code>.
        </p>
      </div>

      <form
        onSubmit={handleLookup}
        className="rounded-[12px] border border-hairline bg-cream-soft p-6 grid gap-4 sm:grid-cols-[1fr_1fr_auto] items-end"
      >
        <div>
          <label className="block text-[13px] font-medium text-ink">Confirmation code</label>
          <input
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="GH-2026-4102"
            className="mt-1.5 h-10 w-full rounded-[8px] border border-hairline-strong bg-cream px-3 font-mono text-[13px] text-ink"
          />
        </div>
        <div>
          <label className="block text-[13px] font-medium text-ink">Email (optional)</label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="hannah.mercer@example.com"
            className="mt-1.5 h-10 w-full rounded-[8px] border border-hairline-strong bg-cream px-3 text-[14px] text-ink"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="h-10 rounded-[8px] bg-forest px-5 text-[14px] font-medium text-cream-soft hover:bg-forest-dark disabled:opacity-60"
        >
          {loading ? "Checking..." : "Look up"}
        </button>
      </form>

      {error ? (
        <div className="rounded-[8px] border border-[#842d24]/25 bg-[#f4e4e2] px-4 py-3 text-[13px] text-[#842d24]">
          {error}
        </div>
      ) : null}

      {reservation ? (
        <section className="rounded-[16px] border border-hairline bg-cream-soft p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-hairline pb-4">
            <div>
              <p className="font-mono text-[13px] text-ink-muted">{reservation.confirmation_code}</p>
              <h2 className="mt-0.5 font-serif text-[28px] text-ink">{reservation.room_name}</h2>
            </div>
            <StatusBadge status={reservation.status} />
          </div>

          <dl className="grid grid-cols-2 gap-4 text-[14px] sm:grid-cols-3">
            <div>
              <dt className="text-[12px] text-ink-muted">Guest</dt>
              <dd className="mt-0.5 text-ink font-medium">{reservation.guest_name}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-ink-muted">Check-in</dt>
              <dd className="mt-0.5 font-mono text-ink tabular-nums">{reservation.check_in}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-ink-muted">Check-out</dt>
              <dd className="mt-0.5 font-mono text-ink tabular-nums">{reservation.check_out}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-ink-muted">Stay length</dt>
              <dd className="mt-0.5 font-mono text-ink tabular-nums">
                {reservation.nights} night{reservation.nights > 1 ? "s" : ""} · {reservation.num_guests}{" "}
                guest{reservation.num_guests > 1 ? "s" : ""}
              </dd>
            </div>
            <div>
              <dt className="text-[12px] text-ink-muted">Estimated total (incl. tax)</dt>
              <dd className="mt-0.5 font-mono font-medium text-ink tabular-nums">
                {formatCurrency(reservation.total_usd)}
              </dd>
            </div>
            <div>
              <dt className="text-[12px] text-ink-muted">Source channel</dt>
              <dd className="mt-0.5 font-mono text-ink-secondary">{reservation.source}</dd>
            </div>
          </dl>

          {reservation.special_requests ? (
            <div className="border-t border-hairline pt-4">
              <p className="text-[12px] text-ink-muted">Special requests</p>
              <p className="mt-1 text-[14px] text-ink">{reservation.special_requests}</p>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
