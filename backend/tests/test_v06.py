"""v0.6: reading shopping lists and shop bills."""
from app.services import list_scan
from app.services.list_scan import parse_lines, _clean

BILL = """SRI MURUGAN SUPERMARKET
12, Gandhi Road, Coimbatore  Ph: 98765 43210
GSTIN 33ABCDE1234F1Z5   Date: 18/11/2026
Item            Qty   Rate   Amount
TOOR DAL 1 KG    1   145.00  145.00
AAVIN MILK 500ML 2    27.00   54.00
Sunflower Oil 1 L    1   165.00  165.00
Sub Total                     364.00
CGST 2.5%                       9.10
TOTAL                         373.10
Thank you, visit again"""

LIST = """Shopping
1. Tomatoes 1kg
2. onion
- Coriander leaves
✓ eggs 12 pcs
onion"""


def test_bill_lines_keep_products_only():
    items = parse_lines(BILL)
    names = [i.name for i in items]
    assert names == ["Toor Dal", "Aavin Milk", "Sunflower Oil"]
    assert items[0].quantity == "1 KG" and items[1].quantity == "500ML"


def test_handwritten_style_list():
    items = parse_lines(LIST)
    assert [i.name for i in items] == ["Tomatoes", "Onion", "Coriander leaves", "Eggs"]
    assert items[0].quantity == "1kg" and items[3].quantity == "12 pcs"


def test_clean_ai_items():
    out = _clean([{"name": "Rice", "quantity": "5 kg"}, "Dal", {"name": "rice"}, {"name": ""}, 7])
    assert [(i.name, i.quantity) for i in out] == [("Rice", "5 kg"), ("Dal", None)]


def test_demo_mode_is_labelled(monkeypatch):
    monkeypatch.setattr(list_scan.extraction, "active_provider", lambda: "mock")
    r = list_scan.scan(b"x", "image/jpeg")
    assert r.mock and r.items and "SAMPLE" in r.warnings[0]


def test_ai_answer_is_used(monkeypatch):
    monkeypatch.setattr(list_scan.extraction, "active_provider", lambda: "gemini")
    monkeypatch.setattr(list_scan.extraction, "_gemini_generate", lambda *a, **k: '{"items":[{"name":"Atta","quantity":"5 kg"}]}')
    r = list_scan.scan(b"x", "image/jpeg")
    assert [i.name for i in r.items] == ["Atta"] and not r.mock
