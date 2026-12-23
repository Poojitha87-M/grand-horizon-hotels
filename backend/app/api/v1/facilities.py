from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.schemas.hotel import FacilityOut, RestaurantOut
from app.services import hotel_service

router = APIRouter()


@router.get("", response_model=list[FacilityOut], summary="List active hotel facilities and hours")
def list_facilities(
    category: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    return [hotel_service.serialize_facility(f) for f in hotel_service.list_facilities(db, category=category)]


@router.get("/restaurants", response_model=list[RestaurantOut], summary="List restaurants, dining timings, and menus")
def list_restaurants(
    query: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    return [hotel_service.serialize_restaurant(r) for r in hotel_service.list_restaurants(db, query=query)]
