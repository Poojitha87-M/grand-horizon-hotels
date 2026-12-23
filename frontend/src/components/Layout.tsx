import { useState, type ReactNode } from "react";
import { NavLink, Link } from "react-router-dom";
import { Menu, X } from "lucide-react";
import { BrandMark } from "./BrandMark";

interface LayoutProps {
  children: ReactNode;
  demoNotice?: string;
}

const NAV_ITEMS = [
  { to: "/", label: "Reception Desk" },
  { to: "/rooms", label: "Rooms & Suites" },
  { to: "/dining", label: "Dining & Wellness" },
  { to: "/status", label: "Reservation Status" },
];

export function Layout({ children, demoNotice }: LayoutProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-h-screen flex flex-col bg-cream text-ink">
      {/* Quiet demo notice bar */}
      <div className="border-b border-hairline bg-cream-deep/70">
        <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-2 px-6 py-1.5 text-[12px] text-ink-secondary">
          <span>
            {demoNotice || "Grand Horizon Hotels & Resorts, Monterey Bay — demonstration property data"}
          </span>
          <span className="font-mono text-[11px] text-ink-muted tabular-nums">
            Front desk +1 (831) 555-0194
          </span>
        </div>
      </div>

      {/* Primary navigation */}
      <header className="sticky top-0 z-30 border-b border-hairline bg-cream/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-[1360px] items-center justify-between px-6">
          <Link to="/" className="shrink-0">
            <BrandMark />
          </Link>

          <nav className="hidden md:flex items-center gap-6" aria-label="Primary">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === "/"}
                className={({ isActive }) =>
                  `text-[14px] transition-colors duration-150 ${
                    isActive
                      ? "text-forest font-medium border-b border-brass pb-0.5"
                      : "text-ink-secondary hover:text-ink"
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="hidden md:flex items-center gap-4">
            <Link
              to="/admin"
              className="text-[13px] text-ink-secondary hover:text-ink transition-colors duration-150"
            >
              Staff portal
            </Link>
            <Link
              to="/"
              className="inline-flex h-9 items-center rounded-[8px] bg-forest px-4 text-[13px] font-medium text-cream-soft transition-colors duration-150 hover:bg-forest-dark"
            >
              Speak with Alex
            </Link>
          </div>

          <button
            type="button"
            className="md:hidden inline-flex h-9 w-9 items-center justify-center rounded-[8px] border border-hairline text-ink"
            aria-label="Toggle navigation menu"
            onClick={() => setMobileOpen((o) => !o)}
          >
            {mobileOpen ? <X size={18} strokeWidth={1.5} /> : <Menu size={18} strokeWidth={1.5} />}
          </button>
        </div>

        {mobileOpen ? (
          <div className="md:hidden border-t border-hairline bg-cream-soft px-6 py-4 space-y-2">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === "/"}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  `block py-2 text-[15px] ${isActive ? "text-forest font-medium" : "text-ink-secondary"}`
                }
              >
                {item.label}
              </NavLink>
            ))}
            <div className="pt-2 border-t border-hairline flex items-center justify-between">
              <Link
                to="/admin"
                onClick={() => setMobileOpen(false)}
                className="text-[14px] text-ink-secondary"
              >
                Staff portal
              </Link>
            </div>
          </div>
        ) : null}
      </header>

      <main className="flex-1">{children}</main>

      <footer className="border-t border-hairline bg-forest text-cream-soft mt-16">
        <div className="mx-auto grid max-w-[1360px] gap-8 px-6 py-12 md:grid-cols-4">
          <div className="md:col-span-2">
            <BrandMark inverted />
            <p className="mt-4 max-w-md text-[14px] leading-relaxed text-cream/75">
              180 Ocean View Boulevard, Monterey Bay, CA 93940. Reception open 24 hours daily with
              direct escalation to our on-duty hospitality team.
            </p>
          </div>
          <div>
            <p className="text-[13px] font-medium text-cream-soft">Guest Desk</p>
            <ul className="mt-3 space-y-2 text-[13px] text-cream/75">
              <li>
                <Link to="/" className="hover:text-cream-soft transition-colors">
                  Voice Receptionist
                </Link>
              </li>
              <li>
                <Link to="/rooms" className="hover:text-cream-soft transition-colors">
                  Rooms &amp; Availability
                </Link>
              </li>
              <li>
                <Link to="/dining" className="hover:text-cream-soft transition-colors">
                  Dining &amp; Facilities
                </Link>
              </li>
              <li>
                <Link to="/status" className="hover:text-cream-soft transition-colors">
                  Reservation Lookup
                </Link>
              </li>
            </ul>
          </div>
          <div>
            <p className="text-[13px] font-medium text-cream-soft">Operations</p>
            <ul className="mt-3 space-y-2 text-[13px] text-cream/75">
              <li>
                <Link to="/admin" className="hover:text-cream-soft transition-colors">
                  Staff Admin Dashboard
                </Link>
              </li>
              <li className="font-mono text-[12px] text-cream/65">Check-in 3:00 PM</li>
              <li className="font-mono text-[12px] text-cream/65">Check-out 12:00 PM</li>
              <li className="font-mono text-[12px] text-cream/65">concierge@grandhorizon-demo.com</li>
            </ul>
          </div>
        </div>
        <div className="border-t border-hairline-light">
          <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-2 px-6 py-4 text-[12px] text-cream/60">
            <span>Grand Horizon Hotels &amp; Resorts — Portfolio Engineering Demo</span>
            <span>All rooms, rates, and bookings are seeded demonstration records</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
