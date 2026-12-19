"""v0.25.1: place search falls back to Nominatim when Photon cannot be reached."""
import sys
import types

import pytest

from app.services import geo

NOMI = [{"lat": "11.0168", "lon": "76.9558", "name": "DMart", "type": "supermarket",
         "address": {"road": "Avanashi Road", "suburb": "Peelamedu", "city": "Coimbatore", "state": "Tamil Nadu"}},
        {"lat": "11.10", "lon": "77.00", "name": "DMart", "type": "supermarket", "address": {"city": "Coimbatore"}}]


class R:
    def __init__(self, data, code=200):
        self.data, self.status_code = data, code

    def json(self):
        return self.data


def fake(monkeypatch, photon):
    calls = []

    def get(url, params=None, headers=None, timeout=None):
        calls.append(url)
        if url == geo.SEARCH_URL:
            return photon()
        return R(NOMI)
    monkeypatch.setitem(sys.modules, "httpx", types.SimpleNamespace(get=get))
    geo._cache.clear()
    return calls


def test_photon_unreachable_uses_nominatim(monkeypatch):
    def down():
        raise ConnectionError("no route")
    calls = fake(monkeypatch, down)
    hits = geo.search("Dmart", 11.02, 76.96)
    assert hits[0].name == "DMart" and hits[0].distance_m < hits[1].distance_m
    assert "Peelamedu" in hits[0].address
    assert calls == [geo.SEARCH_URL, geo.SEARCH_URL, geo.NOMINATIM_SEARCH_URL]  # Photon tried twice


def test_photon_empty_uses_nominatim(monkeypatch):
    calls = fake(monkeypatch, lambda: R({"features": []}))
    assert geo.search("Dmart")[0].name == "DMart"
    assert calls[-1] == geo.NOMINATIM_SEARCH_URL


def test_both_down_gives_clear_message(monkeypatch):
    def get(*a, **k):
        raise ConnectionError("no route")
    monkeypatch.setitem(sys.modules, "httpx", types.SimpleNamespace(get=get))
    geo._cache.clear()
    with pytest.raises(geo.GeoError) as e:
        geo.search("Dmart", 11, 77)
    msg = str(e.value)
    assert "laptop" not in msg and "Map" in msg
    assert "photon: no connection (ConnectionError)" in msg and "nominatim" in msg and "overpass" in msg


def test_nothing_found_is_not_cached(monkeypatch):
    fake(monkeypatch, lambda: R({"features": []}))
    monkeypatch.setattr(geo, "_nominatim_search", lambda *a: [])
    assert geo.search("zzqq") == [] and geo._cache == {}


OVER = {"elements": [
    {"type": "node", "lat": 11.05, "lon": 77.0, "tags": {"name": "DMart", "shop": "supermarket", "addr:street": "Trichy Road"}},
    {"type": "way", "center": {"lat": 11.021, "lon": 76.961}, "tags": {"brand": "DMart", "shop": "supermarket"}},
    {"type": "node", "lat": 11.0, "lon": 77.0, "tags": {}}]}


def test_overpass_when_photon_and_nominatim_fail(monkeypatch):
    calls = []

    def get(url, params=None, headers=None, timeout=None):
        calls.append(url)
        if url in geo.OVERPASS_URLS:
            assert 'nwr["name"~"Dmart",i](around:20000,11.02,76.96)' in params["data"]
            return R(OVER)
        return R(None, 403)
    monkeypatch.setitem(sys.modules, "httpx", types.SimpleNamespace(get=get))
    geo._cache.clear()
    hits = geo.search("Dmart", 11.02, 76.96)
    assert [h.name for h in hits] == ["DMart", "DMart"] and hits[0].distance_m < hits[1].distance_m
    assert hits[1].address == "Trichy Road"
    assert calls[-1] == geo.OVERPASS_URLS[0]


def test_no_position_skips_overpass(monkeypatch):
    calls = fake(monkeypatch, lambda: R({"features": []}))
    geo.search("Dmart")
    assert not any(u in geo.OVERPASS_URLS for u in calls)
