from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query

from ..auth import current_user
from ..models import PlaceHit
from ..services import geo

router = APIRouter(prefix="/places", tags=["places"])


@router.get("/search", response_model=list[PlaceHit])
def search_places(q: str = Query(..., max_length=80), lat: Optional[float] = Query(None, ge=-90, le=90),
                  lng: Optional[float] = Query(None, ge=-180, le=180), uid: str = Depends(current_user)):
    """Search shops and places by name, nearest first-ish (biased to lat/lng when given)."""
    try:
        return geo.search(q, lat, lng)
    except geo.GeoError as e:
        raise HTTPException(503, str(e))


@router.get("/reverse", response_model=Optional[PlaceHit])
def place_here(lat: float = Query(..., ge=-90, le=90), lng: float = Query(..., ge=-180, le=180), uid: str = Depends(current_user)):
    """Name of the place at this position (for 'Use my current location')."""
    try:
        return geo.reverse(lat, lng)
    except geo.GeoError as e:
        raise HTTPException(503, str(e))
