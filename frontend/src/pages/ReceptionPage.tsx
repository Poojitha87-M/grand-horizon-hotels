import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import type { AgentStatus, Room } from "../types";
import { VoiceDesk } from "../components/VoiceDesk";
import { RoomCard } from "../components/RoomCard";
import { ReservationModal } from "../components/ReservationModal";
import { ServiceRequestModal } from "../components/ServiceRequestModal";

export function ReceptionPage() {
  const [agentStatus, setAgentStatus] = useState<AgentStatus | null>(null);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [reserveModalRoom, setReserveModalRoom] = useState<string | undefined>(undefined);
  const [reserveOpen, setReserveOpen] = useState(false);
  const [serviceOpen, setServiceOpen] = useState(false);

  useEffect(() => {
    api.getAgentStatus().then(setAgentStatus).catch(() => setAgentStatus(null));
    api.listRooms().then(setRooms).catch(() => setRooms([]));
  }, []);

  const openReserve = (room?: Room) => {
    setReserveModalRoom(room?.slug);
    setReserveOpen(true);
  };

  return (
    <div className="space-y-16">
      {/* Editorial scene hero — calm plaster wall on left, travertine lobby on right */}
      <section className="relative overflow-hidden border-b border-hairline bg-cream-deep">
        <div className="relative mx-auto max-w-[1360px] min-h-[420px] lg:min-h-[480px] flex items-center">
          <img
            src="/images/hero-lobby.jpg"
            alt="Sunlit lobby and brass concierge desk at Grand Horizon Hotels & Resorts"
            className="absolute inset-0 h-full w-full object-cover object-center"
            fetchPriority="high"
          />
          {/* Subtle cream tonal scrim only on the left reading zone for 4.5+ contrast */}
          <div
            className="absolute inset-0"
            style={{
              background:
                "linear-gradient(90deg, rgba(246,242,234,0.94) 0%, rgba(246,242,234,0.82) 38%, rgba(246,242,234,0.18) 68%, rgba(246,242,234,0.0) 100%)",
            }}
          />

          <div className="relative z-10 max-w-xl px-6 py-16 enter-quiet">
            <p className="text-[13px] font-medium text-forest">
              Monterey Bay, California
            </p>
            <h1 className="mt-3 font-serif text-[44px] sm:text-[56px] leading-[1.04] tracking-[-0.02em] text-ink">
              The coastal concierge desk, open at any hour
            </h1>
            <p className="mt-4 text-[16px] leading-relaxed text-ink-secondary max-w-md">
              Speak directly with Alex to verify suite availability, review dining timings, request
              in-room service, or prepare a reservation from live property records.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <a
                href="#voice-desk"
                className="inline-flex h-11 items-center rounded-[8px] bg-forest px-5 text-[14px] font-medium text-cream-soft transition-colors duration-150 hover:bg-forest-dark"
              >
                Open voice desk
              </a>
              <Link
                to="/rooms"
                className="inline-flex h-11 items-center rounded-[8px] border border-hairline-strong bg-cream-soft/90 px-5 text-[14px] font-medium text-ink transition-colors duration-150 hover:bg-cream-soft"
              >
                Browse suites
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Main interactive Voice Receptionist Desk */}
      <VoiceDesk
        agentStatus={agentStatus}
        onOpenReservationModal={() => openReserve()}
        onOpenServiceModal={() => setServiceOpen(true)}
      />

      {/* Suites preview row fed from live DB */}
      {rooms.length > 0 ? (
        <section className="mx-auto max-w-[1360px] px-6">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-hairline pb-4">
            <div>
              <h2 className="font-serif text-[32px] leading-tight text-ink">Suites &amp; residences</h2>
              <p className="mt-1 text-[14px] text-ink-secondary">
                Rates read live from the Grand Horizon SQLite inventory ledger.
              </p>
            </div>
            <Link to="/rooms" className="text-[14px] font-medium text-forest hover:underline">
              Check date availability
            </Link>
          </div>
          <div className="mt-8 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
            {rooms.map((room) => (
              <RoomCard key={room.id} room={room} onReserve={openReserve} />
            ))}
          </div>
        </section>
      ) : null}

      <ReservationModal
        open={reserveOpen}
        rooms={rooms}
        initialRoomSlug={reserveModalRoom}
        onClose={() => setReserveOpen(false)}
      />
      <ServiceRequestModal open={serviceOpen} onClose={() => setServiceOpen(false)} />
    </div>
  );
}
