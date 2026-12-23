import { useState, type FormEvent } from "react";
import { X, CheckCircle2 } from "lucide-react";
import { api, ApiClientError } from "../lib/api";
import type { GuestServiceRequest } from "../types";

interface ServiceRequestModalProps {
  open: boolean;
  onClose: () => void;
}

export function ServiceRequestModal({ open, onClose }: ServiceRequestModalProps) {
  const [roomNumber, setRoomNumber] = useState("");
  const [guestName, setGuestName] = useState("");
  const [category, setCategory] = useState<GuestServiceRequest["category"]>("room_service");
  const [priority, setPriority] = useState<GuestServiceRequest["priority"]>("normal");
  const [details, setDetails] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<GuestServiceRequest | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const ticket = await api.createGuestService({
        room_number: roomNumber,
        guest_name: guestName,
        category,
        priority,
        details,
      });
      setCreated(ticket);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not submit service request.");
    } finally {
      setSubmitting(false);
    }
  };

  const resetAndClose = () => {
    setCreated(null);
    setError(null);
    setDetails("");
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4">
      <div
        className="w-full max-w-[480px] rounded-[16px] border border-hairline bg-cream-soft p-6 shadow-xl"
        role="dialog"
        aria-label="Guest service request"
      >
        <div className="flex items-start justify-between gap-4 border-b border-hairline pb-4">
          <div>
            <h2 className="font-serif text-[26px] leading-tight text-ink">Guest service request</h2>
            <p className="mt-1 text-[13px] text-ink-secondary">
              Routed directly to housekeeping, dining, or maintenance staff.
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
              <div className="text-[14px]">
                <p className="font-medium text-ink">
                  Ticket logged: <span className="font-mono text-forest">{created.ticket_code}</span>
                </p>
                <p className="mt-1 text-ink-secondary">
                  Our team has received your {created.category.replace("_", " ")} request for room{" "}
                  {created.room_number}.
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
              <div className="rounded-[8px] border border-[#842d24]/25 bg-[#f4e4e2] px-3.5 py-2.5 text-[13px] text-[#842d24]">
                {error}
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-[13px] font-medium text-ink">Room number</label>
                <input
                  required
                  placeholder="408"
                  value={roomNumber}
                  onChange={(e) => setRoomNumber(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-[8px] border border-hairline-strong bg-cream px-3 font-mono text-[13px] text-ink"
                />
              </div>
              <div>
                <label className="block text-[13px] font-medium text-ink">Guest name</label>
                <input
                  required
                  minLength={2}
                  placeholder="Hannah Mercer"
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-[8px] border border-hairline-strong bg-cream px-3 text-[14px] text-ink"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-[13px] font-medium text-ink">Department</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as GuestServiceRequest["category"])}
                  className="mt-1.5 h-10 w-full rounded-[8px] border border-hairline-strong bg-cream px-3 text-[14px] text-ink"
                >
                  <option value="room_service">Room service</option>
                  <option value="housekeeping">Housekeeping</option>
                  <option value="amenities">Amenities</option>
                  <option value="maintenance">Maintenance</option>
                  <option value="transport">Transport</option>
                  <option value="concierge">Concierge</option>
                </select>
              </div>
              <div>
                <label className="block text-[13px] font-medium text-ink">Priority</label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as GuestServiceRequest["priority"])}
                  className="mt-1.5 h-10 w-full rounded-[8px] border border-hairline-strong bg-cream px-3 text-[14px] text-ink"
                >
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[13px] font-medium text-ink">Request details</label>
              <textarea
                required
                minLength={4}
                rows={3}
                placeholder="Describe items, timing, or assistance needed"
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                className="mt-1.5 w-full rounded-[8px] border border-hairline-strong bg-cream px-3 py-2 text-[14px] text-ink"
              />
            </div>

            <div className="flex justify-end gap-3 pt-2">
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
                {submitting ? "Sending..." : "Submit ticket"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
