"""Place search for location reminders ("Buy vegetables" at Reliance SMART).

Uses Photon (photon.komoot.io), a free search over OpenStreetMap that is made for
search-as-you-type and needs no key. Results are biased towards the phone's position.
Shops that are not on OpenStreetMap will not be found; the app then offers
"Use my current location" instead.
"""
from __future__ import annotations

import logging
import math
from typing import Optional

from ..models import PlaceHit
from .products import user_agent

SEARCH_URL = "https://photon.komoot.io/api/"
REVERSE_URL = "https://photon.komoot.io/reverse"
_cache: dict[tuple, list[PlaceHit]] = {}
log = logging.getLogger("remino.geo")


class GeoError(RuntimeError):
    pass


def distance_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2 - lat1), math.radians(lng2 - lng1)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def _address(pr: dict, name: str) -> str:
    street = " ".join(x for x in (pr.get("housenumber"), pr.get("street")) if x)
    parts = [street, pr.get("locality"), pr.get("district"), pr.get("city") or pr.get("county"), pr.get("state"), pr.get("country")]
    out: list[str] = []
    for p in parts:
        if p and p != name and p not in out:
            out.append(p)
    return ", ".join(out)


def parse_photon(data: Optional[dict], lat: Optional[float] = None, lng: Optional[float] = None) -> list[PlaceHit]:
    """Photon GeoJSON -> PlaceHits (pure; tested offline)."""
    hits: list[PlaceHit] = []
    seen: set[tuple] = set()
    for f in (data or {}).get("features") or []:
        try:
            plng, plat = f["geometry"]["coordinates"][:2]
        except Exception:
            continue
        pr = f.get("properties") or {}
        name = pr.get("name") or " ".join(x for x in (pr.get("housenumber"), pr.get("street")) if x) or pr.get("city")
        if not name:
            continue
        key = (name.lower(), round(plat, 4), round(plng, 4))
        if key in seen:
            continue
        seen.add(key)
        dist = round(distance_m(lat, lng, plat, plng)) if lat is not None and lng is not None else None
        hits.append(PlaceHit(name=name[:60], address=_address(pr, name)[:160], lat=plat, lng=plng,
                             distance_m=dist, kind=pr.get("osm_value")))
    return hits


def _get(url: str, params: dict, tries: int = 2, timeout: float = 8) -> dict:
    """GET a JSON answer, trying once more if the connection drops (free map services are often busy).

    The GeoError says what went wrong (connection, error code), so a screenshot of the app tells us why."""
    import httpx

    last: Optional[Exception] = None
    for _ in range(tries):
        try:
            r = httpx.get(url, params=params, headers={"User-Agent": user_agent()}, timeout=timeout)
        except Exception as e:
            last = e
            continue
        if r.status_code != 200:
            raise GeoError(f"Place search is not available right now (error {r.status_code}). Try again soon.")
        try:
            return r.json()
        except Exception as e:
            raise GeoError("Place search sent an unreadable answer.") from e
    raise GeoError(f"no connection ({type(last).__name__})") from last


NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search"


def parse_nominatim_search(data, lat: Optional[float] = None, lng: Optional[float] = None) -> list[PlaceHit]:
    """Nominatim jsonv2 search answer (a list) -> PlaceHits, nearest first when we know where the phone is."""
    hits: list[PlaceHit] = []
    seen: set[tuple] = set()
    for d in data if isinstance(data, list) else []:
        try:
            plat, plng = float(d["lat"]), float(d["lon"])
        except Exception:
            continue
        a = d.get("address") or {}
        name = d.get("name") or (d.get("display_name") or "").split(",")[0].strip()
        if not name:
            continue
        key = (name.lower(), round(plat, 4), round(plng, 4))
        if key in seen:
            continue
        seen.add(key)
        parts = [a.get("road"), a.get("neighbourhood") or a.get("suburb"),
                 a.get("city") or a.get("town") or a.get("village") or a.get("county"), a.get("state")]
        out: list[str] = []
        for x in parts:
            if x and x != name and x not in out:
                out.append(x)
        dist = round(distance_m(lat, lng, plat, plng)) if lat is not None and lng is not None else None
        hits.append(PlaceHit(name=str(name)[:60], address=", ".join(out)[:160], lat=plat, lng=plng,
                             distance_m=dist, kind=d.get("type")))
    if lat is not None and lng is not None:
        hits.sort(key=lambda h: h.distance_m)
    return hits


def _nominatim_search(q: str, lat: Optional[float], lng: Optional[float], limit: int) -> list[PlaceHit]:
    params: dict = {"q": q, "format": "jsonv2", "limit": limit, "addressdetails": 1, "accept-language": "en"}
    if lat is not None and lng is not None:
        d = 0.35  # about 35 km around the phone; places outside it can still show
        params["viewbox"] = f"{lng - d},{lat + d},{lng + d},{lat - d}"
    return parse_nominatim_search(_get(NOMINATIM_SEARCH_URL, params), lat, lng)


OVERPASS_URLS = ("https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter")


def parse_overpass(data: Optional[dict], lat: float, lng: float) -> list[PlaceHit]:
    """Overpass JSON (nodes, ways with a centre) -> PlaceHits, nearest first."""
    hits: list[PlaceHit] = []
    seen: set[tuple] = set()
    for el in (data or {}).get("elements") or []:
        tags = el.get("tags") or {}
        name = tags.get("name") or tags.get("brand")
        c = el if "lat" in el else el.get("center") or {}
        if not name or "lat" not in c:
            continue
        plat, plng = float(c["lat"]), float(c["lon"])
        key = (name.lower(), round(plat, 4), round(plng, 4))
        if key in seen:
            continue
        seen.add(key)
        street = " ".join(x for x in (tags.get("addr:housenumber"), tags.get("addr:street")) if x)
        parts = [street, tags.get("addr:suburb"), tags.get("addr:city")]
        addr = ", ".join(x for x in parts if x and x != name)
        hits.append(PlaceHit(name=str(name)[:60], address=addr[:160], lat=plat, lng=plng,
                             distance_m=round(distance_m(lat, lng, plat, plng)), kind=tags.get("shop") or tags.get("amenity")))
    hits.sort(key=lambda h: h.distance_m)
    return hits


def _overpass_search(q: str, lat: float, lng: float, limit: int, radius_m: int = 20000) -> list[PlaceHit]:
    """Shops and places whose name or brand matches, within 20 km of the phone."""
    import re

    words = [re.escape(w) for w in q.split() if w][:6]
    pattern = ".*".join(words).replace('"', "")
    if not pattern:
        return []
    around = f"(around:{radius_m},{lat},{lng})"
    query = (f'[out:json][timeout:12];(nwr["name"~"{pattern}",i]{around};nwr["brand"~"{pattern}",i]{around};);'
             f"out center 40;")
    last: Optional[GeoError] = None
    for url in OVERPASS_URLS:
        try:
            return parse_overpass(_get(url, {"data": query}, tries=1, timeout=14), lat, lng)[:limit]
        except GeoError as e:
            last = e
    raise last or GeoError("no answer")


def search(q: str, lat: Optional[float] = None, lng: Optional[float] = None, limit: int = 8) -> list[PlaceHit]:
    """Photon first; if it is down or finds nothing, Nominatim; then Overpass (near the phone)."""
    q = " ".join((q or "").split())[:80]
    if len(q) < 2:
        return []
    key = (q.lower(), round(lat, 2) if lat is not None else None, round(lng, 2) if lng is not None else None)
    if key in _cache:
        return _cache[key]
    params: dict = {"q": q, "limit": limit, "lang": "en"}
    if lat is not None and lng is not None:
        params.update(lat=lat, lon=lng, location_bias_scale=0.4)
    services = [("photon", lambda: parse_photon(_get(SEARCH_URL, params), lat, lng)),
                ("nominatim", lambda: _nominatim_search(q, lat, lng, limit))]
    if lat is not None and lng is not None:
        services.append(("overpass", lambda: _overpass_search(q, lat, lng, limit)))
    hits: list[PlaceHit] = []
    errors: list[str] = []
    for name, run in services:
        try:
            hits = run()
        except GeoError as e:
            errors.append(f"{name}: {_short(e)}")
            log.warning("place search %s failed: %s", name, e)
            continue
        if hits:
            break
    if not hits and len(errors) == len(services):
        raise GeoError("Place search is not available right now. Try again soon, or tap Map to pin the place. ("
                       + "; ".join(errors) + ")")
    if len(_cache) > 500:
        _cache.clear()
    if hits:  # do not remember "nothing found": the services may just have been busy
        _cache[key] = hits
    return hits


def _short(e: GeoError) -> str:
    m = str(e)
    if "error " in m:
        return "error " + m.split("error ", 1)[1].split(")", 1)[0]
    return m[:40]


NOMINATIM_URL = "https://nominatim.openstreetmap.org/reverse"
_rev_cache: dict[tuple, Optional[PlaceHit]] = {}
NEAR_M = 120  # a named place this close to the pin is "the place here"


def parse_nominatim(data: Optional[dict], lat: float, lng: float) -> Optional[PlaceHit]:
    """Nominatim jsonv2 reverse answer -> PlaceHit (pure; tested offline)."""
    if not data or "error" in data:
        return None
    a = data.get("address") or {}
    name = (data.get("name") or a.get("amenity") or a.get("shop") or a.get("building") or a.get("tourism")
            or a.get("office") or a.get("road") or a.get("neighbourhood") or a.get("suburb")
            or a.get("city") or a.get("town") or a.get("village"))
    if not name:
        return None
    try:
        plat, plng = float(data.get("lat", lat)), float(data.get("lon", lng))
    except (TypeError, ValueError):
        plat, plng = lat, lng
    parts = [a.get("road"), a.get("neighbourhood") or a.get("suburb"), a.get("city") or a.get("town") or a.get("village") or a.get("county"), a.get("state")]
    out: list[str] = []
    for x in parts:
        if x and x != name and x not in out:
            out.append(x)
    return PlaceHit(name=str(name)[:60], address=", ".join(out)[:160], lat=plat, lng=plng,
                    distance_m=round(distance_m(lat, lng, plat, plng)), kind=data.get("type"))


def pick_nearest(hits: list[PlaceHit]) -> Optional[PlaceHit]:
    """Prefer a named place (a shop, hostel, school) close to the pin over a bare street."""
    if not hits:
        return None
    near = [h for h in hits if h.distance_m is None or h.distance_m <= NEAR_M]
    pool = near or hits
    named = [h for h in pool if h.kind not in (None, "residential", "primary", "secondary", "tertiary", "service", "unclassified", "road", "footway", "house")]
    return sorted(named or pool, key=lambda h: h.distance_m if h.distance_m is not None else 0)[0]


def reverse(lat: float, lng: float) -> Optional[PlaceHit]:
    """Name of the spot under the pin. Photon first, then OpenStreetMap's Nominatim.

    Raises GeoError only when every service failed; returns None when they answered
    but found nothing named here."""
    key = (round(lat, 4), round(lng, 4))
    if key in _rev_cache:
        return _rev_cache[key]
    errors = 0
    hit: Optional[PlaceHit] = None
    try:
        hit = pick_nearest(parse_photon(_get(REVERSE_URL, {"lat": lat, "lon": lng, "limit": 6, "radius": 0.15, "lang": "en"}), lat, lng))
    except GeoError:
        errors += 1
    if hit is None:
        try:
            hit = parse_nominatim(_get(NOMINATIM_URL, {"lat": lat, "lon": lng, "format": "jsonv2", "zoom": 18,
                                                       "addressdetails": 1, "accept-language": "en"}), lat, lng)
        except GeoError:
            errors += 1
    if hit is None and errors == 2:
        raise GeoError("Place names are not available right now. Try again soon.")
    if len(_rev_cache) > 1000:
        _rev_cache.clear()
    _rev_cache[key] = hit
    return hit
