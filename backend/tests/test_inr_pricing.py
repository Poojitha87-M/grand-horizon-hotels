from datetime import date, timedelta

from app.agent.prompts import build_system_prompt
from app.core.formatting import format_inr, format_inr_spoken, normalize_currency_for_speech
from app.db.models import Facility, Reservation, Room, RoomAvailabilityBlock
from app.db.seed import migrate_legacy_usd_demo_data, seed_database
from app.services import hotel_service


def test_format_inr_indian_numbering_system():
    assert format_inr(0) == "₹0"
    assert format_inr(6500) == "₹6,500"
    assert format_inr(12000) == "₹12,000"
    assert format_inr(125000) == "₹1,25,000"
    assert format_inr(1234567.5) == "₹12,34,567.50"
    assert format_inr(-18500) == "-₹18,500"


def test_currency_normalization_for_speech():
    assert format_inr_spoken(125000) == "1,25,000 rupees"
    assert (
        normalize_currency_for_speech("Your total is ₹95,760 for 3 nights.")
        == "Your total is 95,760 rupees for 3 nights."
    )
    assert (
        normalize_currency_for_speech("Base rate is INR 1,25,000 or Rs. 18,500.")
        == "Base rate is 1,25,000 rupees or 18,500 rupees."
    )


def test_system_prompt_instructs_inr_and_rupees():
    prompt = build_system_prompt()
    assert "Indian Rupees" in prompt
    assert "INR" in prompt
    assert "₹" in prompt
    assert "rupees" in prompt.lower()


def test_seed_prices_and_tax_calculation(session_factory):
    db = session_factory()
    try:
        rooms = {r.slug: r for r in hotel_service.list_rooms(db)}
        assert rooms["courtyard-king-suite"].base_rate_cents == 1850000
        assert rooms["horizon-ocean-suite"].base_rate_cents == 2800000
        assert rooms["garden-terrace-villa"].base_rate_cents == 4200000
        assert rooms["cliffside-penthouse"].base_rate_cents == 12500000

        # Ensure no legacy USD symbols in seeded facilities
        for fac in hotel_service.list_facilities(db):
            assert "$" not in fac.access_policy
            assert "USD" not in fac.access_policy

        # Verify quote arithmetic matches DB and no double conversion occurs
        ci = date.today() + timedelta(days=30)
        co = ci + timedelta(days=4)
        avail = hotel_service.check_availability(
            db, check_in=ci, check_out=co, guests=2, room_identifier="cliffside-penthouse"
        )
        assert avail.currency == "INR"
        ph = avail.rooms[0]
        assert ph.avg_nightly_rate_cents == 12500000
        assert ph.avg_nightly_rate_inr == 125000.0
        assert ph.subtotal_cents == 50000000
        assert ph.taxes_cents == 7000000
        assert ph.total_cents == 57000000
        assert ph.total_inr == 570000.0
    finally:
        db.close()


def test_legacy_usd_demo_migration_is_idempotent_and_preserves_custom_rates(session_factory):
    db = session_factory()
    try:
        # Reset selected rows back to exact legacy USD demo seed values
        courtyard = db.query(Room).filter(Room.slug == "courtyard-king-suite").one()
        horizon = db.query(Room).filter(Room.slug == "horizon-ocean-suite").one()
        villa = db.query(Room).filter(Room.slug == "garden-terrace-villa").one()
        penthouse = db.query(Room).filter(Room.slug == "cliffside-penthouse").one()

        courtyard.base_rate_cents = 38500
        horizon.base_rate_cents = 59000
        villa.base_rate_cents = 74000
        # Simulate a custom admin-edited INR price that must NOT be overwritten
        penthouse.base_rate_cents = 14900000

        block = db.query(RoomAvailabilityBlock).filter(RoomAvailabilityBlock.room_id == villa.id).one()
        block.override_rate_cents = 79500

        res = db.query(Reservation).filter(Reservation.room_id == horizon.id).first()
        res.nightly_rate_cents = 59000
        res.subtotal_cents = 59000 * res.nights
        res.taxes_cents = round(res.subtotal_cents * 0.14)
        res.total_cents = res.subtotal_cents + res.taxes_cents

        spa = db.query(Facility).filter(Facility.slug == "cedar-botanical-spa").one()
        spa.access_policy = "Thermal circuit included with any 60-minute treatment; day passes available for $65"
        db.commit()

        first = migrate_legacy_usd_demo_data(db)
        db.commit()
        assert first["rooms"] == 3
        assert first["blocks"] == 1
        assert first["reservations"] == 1
        assert first["facilities"] == 1

        # Verify updated values and untouched custom penthouse rate
        assert courtyard.base_rate_cents == 1850000
        assert horizon.base_rate_cents == 2800000
        assert villa.base_rate_cents == 4200000
        assert penthouse.base_rate_cents == 14900000
        assert block.override_rate_cents == 4800000
        assert res.nightly_rate_cents == 2800000
        assert res.total_cents == round(2800000 * res.nights * 1.14)
        assert "₹3,500" in spa.access_policy

        # Second run (and full seed_database re-run) must be a complete no-op
        second = migrate_legacy_usd_demo_data(db)
        assert second == {"rooms": 0, "blocks": 0, "reservations": 0, "facilities": 0}
        seed_database(db)
        assert penthouse.base_rate_cents == 14900000
    finally:
        db.close()
