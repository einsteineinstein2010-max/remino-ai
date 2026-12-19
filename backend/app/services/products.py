"""Barcode -> product name, using the free Open Food Facts database (no key needed).

Open Food Facts asks every app to send a User-Agent naming itself, and allows about
15 product lookups per minute per IP address. Results are cached in memory so the same
barcode is only looked up once per server run.

Coverage of Indian products is incomplete. When a barcode is not found the app asks
the user to type the product name; nothing is guessed.
"""
from __future__ import annotations

import re
from typing import Optional

from ..config import settings
from ..models import Product


def user_agent() -> str:
    # Open Food Facts asks for "AppName/Version (contact email)". Set OFF_CONTACT in backend/.env.
    return f"ReminoAI/0.3 ({settings.OFF_CONTACT or 'student project'})"


URL = "https://world.openfoodfacts.org/api/v2/product/{code}.json"
FIELDS = "product_name,product_name_en,generic_name,brands,quantity,image_front_small_url,image_small_url"

_cache: dict[str, Product] = {}

# Demo products: work with no internet, so the hackathon demo never depends on Wi-Fi.
# Print demo/demo_barcode.png and scan it. Real products still come from the databases.
DEMO = {
    "8901234000014": ("Aavin Toned Milk", "Aavin", "500 ml"),
    "8901234000021": ("Parle-G Biscuits", "Parle", "800 g"),
}
for _c, (_n, _b, _q) in DEMO.items():
    _cache[_c] = Product(barcode=_c, found=True, name=_n, brand=_b, quantity=_q)


class BadBarcode(ValueError):
    pass


def clean_barcode(raw: str) -> str:
    code = re.sub(r"[\s-]", "", raw or "")
    if not re.fullmatch(r"\d{8,14}", code):
        raise BadBarcode("A barcode is 8 to 14 digits. Check the number under the barcode.")
    return code


def _first(*vals: Optional[str]) -> Optional[str]:
    for v in vals:
        if isinstance(v, str) and v.strip():
            return v.strip()
    return None


def parse_off(code: str, status_code: int, data: Optional[dict]) -> Product:
    """Turn an Open Food Facts response into a Product. Pure function (tested offline)."""
    if status_code == 404 or not data or data.get("status") in (0, "0", "failure"):
        return Product(barcode=code, found=False, message="This product is not in the Open Food Facts database yet. Type its name.")
    p = data.get("product") or {}
    name = _first(p.get("product_name_en"), p.get("product_name"), p.get("generic_name"))
    brand = _first((p.get("brands") or "").split(",")[0])
    if not name and not brand:
        return Product(barcode=code, found=False, message="The database has this barcode but no product name. Type its name.")
    return Product(
        barcode=code, found=True, name=name or brand, brand=brand,
        quantity=_first(p.get("quantity")),
        image_url=_first(p.get("image_front_small_url"), p.get("image_small_url")),
    )


def lookup(raw: str) -> Product:
    code = clean_barcode(raw)
    if code in _cache:
        return _cache[code]
    try:
        import httpx

        r = httpx.get(URL.format(code=code), params={"fields": FIELDS},
                      headers={"User-Agent": user_agent()}, timeout=12)
    except Exception:
        # Not cached: the next try may work once the laptop is back online.
        return Product(barcode=code, found=False,
                       message="Could not reach the product database. Check the laptop's internet, or type the name.")
    if r.status_code in (429, 503):
        return Product(barcode=code, found=False, message="The product database is busy. Wait a minute, or type the name.")
    try:
        data = r.json()
    except Exception:
        data = None
    product = parse_off(code, r.status_code, data)
    if not product.found:
        # Second chance: UPCitemdb's free trial lookup (about 100 per day), good for imported brands.
        alt = _upcitemdb(code)
        if alt:
            product = alt
    _cache[code] = product
    return product


def parse_upcitemdb(code: str, data: Optional[dict]) -> Optional[Product]:
    items = (data or {}).get("items") or []
    if not items:
        return None
    it = items[0]
    name = _first(it.get("title"))
    if not name:
        return None
    imgs = it.get("images") or []
    return Product(barcode=code, found=True, name=name, brand=_first(it.get("brand")),
                   quantity=_first(it.get("size")), image_url=_first(imgs[0]) if imgs else None)


def _upcitemdb(code: str) -> Optional[Product]:
    try:
        import httpx

        r = httpx.get("https://api.upcitemdb.com/prod/trial/lookup", params={"upc": code},
                      headers={"User-Agent": user_agent()}, timeout=10)
        if r.status_code != 200:
            return None
        return parse_upcitemdb(code, r.json())
    except Exception:
        return None
