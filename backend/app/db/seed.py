import json
import logging
from datetime import date, timedelta

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import hash_password, verify_password
from app.db.models import (
    AdminUser,
    EscalationTicket,
    Facility,
    Guest,
    GuestServiceRequest,
    Reservation,
    Restaurant,
    Room,
    RoomAvailabilityBlock,
)

logger = logging.getLogger(__name__)

# Exact legacy USD demo values -> realistic Indian luxury hotel INR values (stored in paise).
_LEGACY_ROOM_RATES_CENTS: dict[str, tuple[int, int]] = {
    "courtyard-king-suite": (38500, 1850000),      # ₹18,500 / night
    "horizon-ocean-suite": (59000, 2800000),       # ₹28,000 / night
    "garden-terrace-villa": (74000, 4200000),      # ₹42,000 / night
    "cliffside-penthouse": (135000, 12500000),     # ₹1,25,000 / night
}
_LEGACY_BLOCK_OVERRIDE_CENTS = {
    "garden-terrace-villa": (79500, 4800000),      # ₹48,000 / night
}
_LEGACY_FACILITY_POLICIES: dict[str, tuple[str, str]] = {
    "cedar-botanical-spa": (
        "Thermal circuit included with any 60-minute treatment; day passes available for $65",
        "Thermal circuit included with any 60-minute treatment; day passes available for ₹3,500",
    ),
    "valet-and-transfers": (
        "Valet parking $45/night; EV charging complimentary for guests; airport transfer from $85",
        "Valet parking ₹1,500/night; EV charging complimentary for guests; airport transfer from ₹4,500",
    ),
}


def migrate_legacy_usd_demo_data(db: Session) -> dict[str, int]:
    """Idempotently migrate exact legacy USD demo seed records to INR demo pricing.

    Uses SQLAlchemy ORM so it works identically on SQLite and PostgreSQL and
    never overwrites custom admin-edited INR rates or reservations.
    """
    settings = get_settings()
    tax_rate = settings.hotel_tax_rate
    counts = {"rooms": 0, "blocks": 0, "reservations": 0, "facilities": 0}

    rooms_by_slug = {r.slug: r for r in db.query(Room).all()}
    for slug, (old_cents, new_cents) in _LEGACY_ROOM_RATES_CENTS.items():
        room = rooms_by_slug.get(slug)
        if room and room.base_rate_cents == old_cents:
            room.base_rate_cents = new_cents
            counts["rooms"] += 1

    for slug, (old_override, new_override) in _LEGACY_BLOCK_OVERRIDE_CENTS.items():
        room = rooms_by_slug.get(slug)
        if not room:
            continue
        blocks = (
            db.query(RoomAvailabilityBlock)
            .filter(
                RoomAvailabilityBlock.room_id == room.id,
                RoomAvailabilityBlock.override_rate_cents == old_override,
            )
            .all()
        )
        for block in blocks:
            block.override_rate_cents = new_override
            counts["blocks"] += 1

    room_by_id = {r.id: r for r in rooms_by_slug.values()}
    for res in db.query(Reservation).all():
        room = room_by_id.get(res.room_id)
        if not room:
            continue
        mapping = _LEGACY_ROOM_RATES_CENTS.get(room.slug)
        if mapping and res.nightly_rate_cents == mapping[0]:
            new_nightly = mapping[1]
            subtotal = new_nightly * res.nights
            taxes = round(subtotal * tax_rate)
            res.nightly_rate_cents = new_nightly
            res.subtotal_cents = subtotal
            res.taxes_cents = taxes
            res.total_cents = subtotal + taxes
            counts["reservations"] += 1

    for slug, (old_policy, new_policy) in _LEGACY_FACILITY_POLICIES.items():
        fac = db.query(Facility).filter(Facility.slug == slug).first()
        if fac and fac.access_policy == old_policy:
            fac.access_policy = new_policy
            counts["facilities"] += 1

    if any(counts.values()):
        logger.info("Migrated legacy USD demo records to INR: %s", counts)
    return counts


def seed_database(db: Session) -> None:
    """Idempotently populate demonstration data for Grand Horizon Hotels & Resorts."""
    settings = get_settings()

    # 1. Seed demo admin account (normalize email to match /auth/login lookup)
    admin_email = settings.demo_admin_email.strip().lower()
    existing_admin = (
        db.query(AdminUser).filter(func.lower(AdminUser.email) == admin_email).first()
    )
    if not existing_admin:
        db.add(
            AdminUser(
                email=admin_email,
                full_name=settings.demo_admin_name,
                hashed_password=hash_password(settings.demo_admin_password),
                role="front_desk_manager",
                is_active=True,
            )
        )
        logger.info("Seeded demo admin account: %s", admin_email)
    elif existing_admin.email != admin_email:
        existing_admin.email = admin_email
        logger.info("Normalized admin account email: %s", admin_email)

    if existing_admin and settings.sync_demo_admin_on_startup:
        changed = False
        if not verify_password(settings.demo_admin_password, existing_admin.hashed_password):
            existing_admin.hashed_password = hash_password(settings.demo_admin_password)
            changed = True
        if not existing_admin.is_active:
            existing_admin.is_active = True
            changed = True
        if changed:
            logger.info("Synchronized admin account credentials from environment: %s", admin_email)

    # 2. Seed rooms
    room_specs = [
        {
            "slug": "courtyard-king-suite",
            "name": "Courtyard King Suite",
            "category": "Suite",
            "short_summary": "Quiet botanical courtyard views with limewash walls, deep soaking tub, and sitting alcove.",
            "description": (
                "Positioned above our olive courtyard on the quieter east wing, the Courtyard King Suite pairs "
                "warm limewash plaster and pale oak millwork with a reading alcove, walk-in limestone shower, "
                "and French balcony doors that open to coastal morning air."
            ),
            "bed_config": "1 King Bed",
            "max_guests": 2,
            "size_sqm": 48,
            "floor_range": "Floors 2–4",
            "view_type": "Botanical Courtyard",
            "base_rate_cents": 1850000,
            "total_units": 6,
            "amenities": [
                "Private French balcony",
                "Limestone rainfall shower & soaking tub",
                "Espresso bar & local herbal teas",
                "Dedicated work desk",
                "High-speed Wi-Fi",
                "Evening turndown service",
            ],
            "image_url": "/images/suite-courtyard.jpg",
        },
        {
            "slug": "horizon-ocean-suite",
            "name": "Horizon Ocean Suite",
            "category": "Ocean Suite",
            "short_summary": "Uninterrupted Monterey Bay views, private furnished terrace, and separate living parlor.",
            "description": (
                "Our signature coastal suite frames the Pacific horizon through floor-to-ceiling sheer linen drapes. "
                "A generous living parlor leads onto a teak terrace ideal for morning coffee or sunset dining, "
                "while the bedroom is dressed in crisp Belgian linen and brushed brass lighting."
            ),
            "bed_config": "1 King Bed + Daybed",
            "max_guests": 3,
            "size_sqm": 68,
            "floor_range": "Floors 3–6",
            "view_type": "Full Ocean View",
            "base_rate_cents": 2800000,
            "total_units": 5,
            "amenities": [
                "Furnished private ocean terrace",
                "Separate sitting parlor",
                "Double-vanity marble bath",
                "Curated coastal minibar",
                "Complimentary morning pastries",
                "High-speed Wi-Fi",
            ],
            "image_url": "/images/suite-horizon.jpg",
        },
        {
            "slug": "garden-terrace-villa",
            "name": "Garden Terrace Villa",
            "category": "Villa",
            "short_summary": "Ground-floor sanctuary with bronze glass doors opening onto a private walled garden.",
            "description": (
                "Designed for families and longer stays, the Garden Terrace Villa offers two sleeping bays, "
                "a timber-ceiling living salon, and a secluded hedge-lined patio with dining table and outdoor "
                "heated shower steps from the cypress pool deck."
            ),
            "bed_config": "1 King Bed + 2 Twin Beds",
            "max_guests": 4,
            "size_sqm": 94,
            "floor_range": "Ground Level",
            "view_type": "Private Garden",
            "base_rate_cents": 4200000,
            "total_units": 3,
            "amenities": [
                "Walled private garden patio",
                "Outdoor heated rain shower",
                "Two full bathrooms",
                "Dining table for four",
                "Dedicated villa butler desk",
                "Direct pool terrace access",
            ],
            "image_url": "/images/suite-garden.jpg",
        },
        {
            "slug": "cliffside-penthouse",
            "name": "Cliffside Penthouse Residence",
            "category": "Penthouse",
            "short_summary": "Top-floor residence with travertine fireplace, wraparound balcony, and private dining salon.",
            "description": (
                "Crowning the west wing, the Cliffside Penthouse spans a travertine-hearth living salon, "
                "six-seat dining room, butler pantry, and panoramic wraparound balcony above the shoreline. "
                "Includes private airport transfer coordination and priority restaurant seating."
            ),
            "bed_config": "2 King Bedrooms",
            "max_guests": 4,
            "size_sqm": 148,
            "floor_range": "Floor 7 (Private Lift)",
            "view_type": "Panoramic Ocean & Coastline",
            "base_rate_cents": 12500000,
            "total_units": 1,
            "amenities": [
                "Private elevator vestibule",
                "Wood-burning travertine fireplace",
                "Wraparound panoramic terrace",
                "Butler pantry & wine fridge",
                "Priority dining & spa booking",
                "Complimentary valet parking",
            ],
            "image_url": "/images/suite-penthouse.jpg",
        },
    ]

    room_map: dict[str, Room] = {}
    for spec in room_specs:
        existing = db.query(Room).filter(Room.slug == spec["slug"]).first()
        if not existing:
            existing = Room(
                slug=spec["slug"],
                name=spec["name"],
                category=spec["category"],
                short_summary=spec["short_summary"],
                description=spec["description"],
                bed_config=spec["bed_config"],
                max_guests=spec["max_guests"],
                size_sqm=spec["size_sqm"],
                floor_range=spec["floor_range"],
                view_type=spec["view_type"],
                base_rate_cents=spec["base_rate_cents"],
                total_units=spec["total_units"],
                amenities_json=json.dumps(spec["amenities"]),
                image_url=spec["image_url"],
                is_active=True,
            )
            db.add(existing)
            db.flush()
        room_map[spec["slug"]] = existing

    # 3. Seed facilities
    facility_specs = [
        {
            "slug": "cypress-infinity-pool",
            "name": "Cypress Infinity Pool & Terrace",
            "category": "recreation",
            "description": "Saltwater infinity pool heated year-round to 82°F, lined with cream sandstone cabanas and towel service.",
            "location": "South Terrace, Level 1",
            "hours": "Daily, 7:00 AM – 9:00 PM",
            "access_policy": "Complimentary for registered guests; cabanas reserved at the pool desk",
            "reservation_required": False,
        },
        {
            "slug": "cedar-botanical-spa",
            "name": "Cedar & Sea Botanical Spa",
            "category": "wellness",
            "description": "Full-service coastal spa with six treatment suites, cedar sauna, eucalyptus steam room, and quiet courtyard lounge.",
            "location": "East Pavilion, Level 1",
            "hours": "Daily, 9:00 AM – 8:00 PM",
            "access_policy": "Thermal circuit included with any 60-minute treatment; day passes available for ₹3,500",
            "reservation_required": True,
        },
        {
            "slug": "fitness-atelier",
            "name": "Movement & Fitness Atelier",
            "category": "wellness",
            "description": "Sunlit studio equipped with Technogym cardio machines, free weights, Pilates reformers, and guided coastal yoga.",
            "location": "East Pavilion, Level 2",
            "hours": "24 hours daily (guided yoga at 7:30 AM & 5:30 PM)",
            "access_policy": "Complimentary with room keycard; yoga mats provided",
            "reservation_required": False,
        },
        {
            "slug": "harbor-study-business",
            "name": "The Harbor Study & Boardroom",
            "category": "business",
            "description": "Quiet executive library with private meeting suite for up to 12 guests, fiber Wi-Fi, and presentation display.",
            "location": "Mezzanine, West Wing",
            "hours": "Daily, 6:30 AM – 10:00 PM",
            "access_policy": "Library open to all guests; private boardroom booked per half-day",
            "reservation_required": True,
        },
        {
            "slug": "valet-and-transfers",
            "name": "Valet Parking & Coastal Transfers",
            "category": "concierge",
            "description": "Covered valet parking with EV Level 2 charging bays, complimentary town bicycles, and private sedan transfers to Monterey Airport.",
            "location": "Main Carriage Courtyard",
            "hours": "24 hours daily",
            "access_policy": "Valet parking ₹1,500/night; EV charging complimentary for guests; airport transfer from ₹4,500",
            "reservation_required": False,
        },
    ]
    for spec in facility_specs:
        if not db.query(Facility).filter(Facility.slug == spec["slug"]).first():
            db.add(Facility(**spec, is_active=True))

    # 4. Seed restaurants
    restaurant_specs = [
        {
            "slug": "marlowe-dining-room",
            "name": "The Marlowe Dining Room",
            "cuisine": "Coastal California Fine Dining",
            "description": "Our signature limestone-arched dining room highlighting Monterey Bay seafood, hearth-roasted vegetables, and estate wines.",
            "location": "Lobby Level, Ocean Wing",
            "breakfast_hours": "Daily, 7:00 AM – 10:30 AM",
            "lunch_hours": "Daily, 12:00 PM – 2:30 PM",
            "dinner_hours": "Tue–Sun, 5:30 PM – 10:00 PM",
            "dress_code": "Smart casual (jackets welcomed for dinner)",
            "signature_dishes": [
                "Charred Pacific halibut with fennel broth",
                "Dungeness crab tagliolini with Meyer lemon",
                "Sonoma duck breast with roasted fig jus",
            ],
            "reservation_phone": "Ext. 4100",
        },
        {
            "slug": "olive-court-cafe",
            "name": "Olive Court Café & Conservatory",
            "cuisine": "Artisan Bakery, Espresso & Light Fare",
            "description": "Daylit conservatory opening onto the olive courtyard serving house-baked sourdough pastries, salads, and single-origin coffee.",
            "location": "East Courtyard, Ground Level",
            "breakfast_hours": "Daily, 6:30 AM – 11:00 AM",
            "lunch_hours": "Daily, 11:30 AM – 4:30 PM",
            "dinner_hours": "Closed (afternoon wine bar 4:30 PM – 7:00 PM)",
            "dress_code": "Resort casual",
            "signature_dishes": [
                "Cardamom morning bun & cultured butter",
                "Heirloom tomato tartine with burrata",
                "Chilled coastal shrimp salad",
            ],
            "reservation_phone": "Ext. 4110",
        },
        {
            "slug": "lantern-veranda-bar",
            "name": "Lantern Veranda Lounge",
            "cuisine": "Small Plates, Cellar Wines & Botanical Cocktails",
            "description": "Fireside ocean veranda overlooking the cypress lawn offering classic cocktails, non-alcoholic botanical infusions, and supper plates.",
            "location": "West Veranda, Lobby Level",
            "breakfast_hours": "Closed",
            "lunch_hours": "Fri–Sun, 1:00 PM – 4:00 PM",
            "dinner_hours": "Daily, 4:00 PM – 11:30 PM (kitchen until 10:30 PM)",
            "dress_code": "Smart casual",
            "signature_dishes": [
                "Oysters on the half shell with elderflower mignonette",
                "Warm cast-iron rosemary focaccia",
                "Aged coastal cheddar & quince board",
            ],
            "reservation_phone": "Ext. 4120",
        },
        {
            "slug": "in-room-dining",
            "name": "24-Hour In-Room Dining",
            "cuisine": "Full Seasonal Menu & Late-Night Supper",
            "description": "Discreet private dining delivered directly to your suite or terrace, featuring breakfast trays, family suppers, and overnight classics.",
            "location": "Delivered to all suites & villas",
            "breakfast_hours": "Daily, 6:00 AM – 11:30 AM",
            "lunch_hours": "Daily, 11:30 AM – 5:00 PM",
            "dinner_hours": "Daily, 5:00 PM – 11:00 PM (overnight menu 11:00 PM – 6:00 AM)",
            "dress_code": "Private in-suite",
            "signature_dishes": [
                "Monterey classic breakfast tray",
                "Grilled herb chicken club",
                "Warm dark chocolate pot de crème",
            ],
            "reservation_phone": "Ext. 4200",
        },
    ]
    for spec in restaurant_specs:
        if not db.query(Restaurant).filter(Restaurant.slug == spec["slug"]).first():
            db.add(
                Restaurant(
                    slug=spec["slug"],
                    name=spec["name"],
                    cuisine=spec["cuisine"],
                    description=spec["description"],
                    location=spec["location"],
                    breakfast_hours=spec["breakfast_hours"],
                    lunch_hours=spec["lunch_hours"],
                    dinner_hours=spec["dinner_hours"],
                    dress_code=spec["dress_code"],
                    signature_dishes_json=json.dumps(spec["signature_dishes"]),
                    reservation_phone=spec["reservation_phone"],
                    is_active=True,
                )
            )

    # 5. Seed realistic sample reservations, guests, service tickets & escalations (only if empty)
    if db.query(Reservation).count() == 0:
        today = date.today()
        g1 = Guest(full_name="Hannah Mercer", email="hannah.mercer@example.com", phone="+1 (415) 555-0142", vip_tier="returning")
        g2 = Guest(full_name="David Takahashi", email="d.takahashi@example.com", phone="+1 (206) 555-0188", vip_tier="standard")
        g3 = Guest(full_name="Priya Nair", email="priya.nair@example.com", phone="+1 (650) 555-0117", vip_tier="vip")
        db.add_all([g1, g2, g3])
        db.flush()

        tax_rate = settings.hotel_tax_rate
        samples = [
            ("GH-2026-4102", room_map["horizon-ocean-suite"], g1, today + timedelta(days=2), 3, 2, "High floor preferred, hypoallergenic pillows", "confirmed", "voice_agent"),
            ("GH-2026-4118", room_map["courtyard-king-suite"], g2, today + timedelta(days=5), 2, 2, "Early check-in request around 1:00 PM", "pending_review", "voice_agent"),
            ("GH-2026-4124", room_map["cliffside-penthouse"], g3, today + timedelta(days=1), 4, 3, "Anniversary flowers and late arrival at 9:30 PM", "confirmed", "web_form"),
        ]
        for code, room, guest, check_in, nights, num_guests, notes, status, source in samples:
            subtotal = room.base_rate_cents * nights
            taxes = round(subtotal * tax_rate)
            db.add(
                Reservation(
                    confirmation_code=code,
                    room_id=room.id,
                    guest_id=guest.id,
                    check_in=check_in,
                    check_out=check_in + timedelta(days=nights),
                    nights=nights,
                    num_guests=num_guests,
                    nightly_rate_cents=room.base_rate_cents,
                    subtotal_cents=subtotal,
                    taxes_cents=taxes,
                    total_cents=subtotal + taxes,
                    special_requests=notes,
                    status=status,
                    source=source,
                )
            )

        # Sample seasonal block so availability logic exercises blocked units too
        db.add(
            RoomAvailabilityBlock(
                room_id=room_map["garden-terrace-villa"].id,
                date=today + timedelta(days=7),
                blocked_units=1,
                override_rate_cents=4800000,
                note="Scheduled patio stone sealing (demo block)",
            )
        )

    if db.query(GuestServiceRequest).count() == 0:
        db.add_all(
            [
                GuestServiceRequest(
                    ticket_code="SR-3081",
                    room_number="408",
                    guest_name="Hannah Mercer",
                    category="room_service",
                    details="Two chamomile teas and warm almond croissants requested for 8:15 AM.",
                    priority="normal",
                    status="open",
                ),
                GuestServiceRequest(
                    ticket_code="SR-3084",
                    room_number="214",
                    guest_name="Thomas Reed",
                    category="housekeeping",
                    details="Additional down pillows and crisp cotton blanket before turndown.",
                    priority="normal",
                    status="in_progress",
                ),
            ]
        )

    if db.query(EscalationTicket).count() == 0:
        db.add(
            EscalationTicket(
                escalation_code="ESC-1042",
                conversation_id="demo-seed-escalation",
                guest_name="Rachel Alvarez",
                guest_contact="+1 (310) 555-0169",
                reason="Private event buyout inquiry (32 guests)",
                summary="Guest requested pricing and terrace availability for a private coastal rehearsal dinner and 14-room block next September.",
                status="open",
                assigned_to="Claire Bennett",
            )
        )

    migrate_legacy_usd_demo_data(db)
    db.commit()
    logger.info("Database seed verification complete.")
