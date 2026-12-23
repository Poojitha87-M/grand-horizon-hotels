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
    <div className="space-y-12">
      {/* Editorial scene hero — cream wash strictly over left calm plaster wall */}
      <section className="relative overflow-hidden border-b border-hairline bg-cream-deep">
        <div className="relative mx-auto flex min-h-[380px] max-w-[1360px] items-center lg:min-h-[420px]">
          <img
            src="/images/hero-lobby.jpg"
            alt="Sunlit lobby and brass concierge desk at Grand Horizon Hotels & Resorts"
            className="absolute inset-0 h-full w-full object-cover object-center"
            fetchPriority="high"
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                "linear-gradient(90deg, rgba(246,242,234,0.92) 0%, rgba(246,242,234,0.78) 32%, rgba(246,242,234,0.0) 52%)",
            }}
          />

          <div className="relative z-10 max-w-lg px-6 py-12 enter-quiet">
            <p className="text-[13px] font-medium text-forest">
              Monterey Bay, California
            </p>
            <h1 className="mt-3 font-serif text-[40px] leading-[1.06] tracking-[-0.02em] text-ink sm:text-[52px]">
              The coastal concierge desk, open at any hour
            </h1>
            <p className="mt-4 max-w-md text-[15px] leading-relaxed text-ink-secondary">
              Speak directly with Alex to verify suite availability, check dining hours, log room
              requests, or prepare a reservation request.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <a
                href="#voice-desk"
                className="inline-flex h-11 items-center rounded-[8px] bg-forest px-5 text-[14px] font-medium text-cream-soft transition-colors duration-150 hover:bg-forest-dark"
              >
                Open voice desk
              </a>
              <Link
                to="/rooms"
                className="inline-flex h-11 items-center rounded-[8px] border border-hairline-strong bg-cream-soft px-5 text-[14px] font-medium text-ink transition-colors duration-150 hover:bg-cream-deep"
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

      {/* Suites preview — generous 2x2 editorial gallery */}
      {rooms.length > 0 ? (
        <section className="mx-auto max-w-[1360px] px-6 pt-4">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-hairline pb-4">
            <div>
              <h2 className="font-serif text-[32px] leading-tight text-ink">
                Suites &amp; residences
              </h2>
              <p className="mt-1 text-[14px] text-ink-secondary">
                Current nightly rates across our Monterey Bay wings and private garden villas.
              </p>
            </div>
            <Link
              to="/rooms"
              className="text-[14px] font-medium text-forest hover:underline transition-colors duration-150"
            >
              Check date availability
            </Link>
          </div>
          <div className="mt-8 grid gap-6 md:grid-cols-2">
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
