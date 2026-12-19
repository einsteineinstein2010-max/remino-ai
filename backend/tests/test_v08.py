"""v0.8: place search for location reminders."""
import sys
import types

import pytest

from app.models import Place
from app.services import geo

PHOTON = {"features": [
    {"geometry": {"coordinates": [76.9285, 11.0702]}, "properties": {"name": "Reliance SMART Superstore", "street": "Thudiyalur Road", "district": "Saravanampatti", "city": "Coimbatore", "state": "Tamil Nadu", "country": "India", "osm_value": "supermarket"}},
    {"geometry": {"coordinates": [76.9285, 11.0702]}, "properties": {"name": "Reliance SMART Superstore", "city": "Coimbatore"}},  # duplicate
    {"geometry": {"coordinates": [76.95, 11.02]}, "properties": {"name": "Coimbatore", "city": "Coimbatore", "state": "Tamil Nadu", "country": "India"}},
    {"geometry": {}, "properties": {"name": "broken"}},
]}


def test_parse_photon_names_addresses_distance():
    hits = geo.parse_photon(PHOTON, 11.0, 76.95)
    assert [h.name for h in hits] == ["Reliance SMART Superstore", "Coimbatore"]
    assert hits[0].address == "Thudiyalur Road, Saravanampatti, Coimbatore, Tamil Nadu, India"
    assert 7000 < hits[0].distance_m < 9000 and hits[0].kind == "supermarket"
    assert hits[1].address == "Tamil Nadu, India"  # the name is not repeated


def test_no_position_means_no_distance():
    assert geo.parse_photon(PHOTON)[0].distance_m is None


def test_search_sends_bias_and_caches(monkeypatch):
    calls = []

    class R:
        status_code = 200
        def json(self):
            return PHOTON

    def get(url, params=None, headers=None, timeout=None):
        calls.append(params)
        assert "ReminoAI" in headers["User-Agent"]
        return R()

    monkeypatch.setitem(sys.modules, "httpx", types.SimpleNamespace(get=get))
    geo._cache.clear()
    assert geo.search(" reliance  ", 11.0, 76.95)[0].name.startswith("Reliance")
    geo.search("Reliance", 11.0, 76.95)
    assert len(calls) == 1 and calls[0]["q"] == "reliance" and calls[0]["lat"] == 11.0
    assert geo.search("r", 11.0, 76.95) == []


def test_search_errors_are_explained(monkeypatch):
    class R:
        status_code = 502
    monkeypatch.setitem(sys.modules, "httpx", types.SimpleNamespace(get=lambda *a, **k: R()))
    geo._cache.clear()
    with pytest.raises(geo.GeoError, match="not available"):
        geo.search("big bazaar")


def test_place_keeps_address():
    p = Place(name="Reliance SMART", lat=11.07, lng=76.93, address="Thudiyalur Road, Coimbatore")
    assert p.address.startswith("Thudiyalur")
