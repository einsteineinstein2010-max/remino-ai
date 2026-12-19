from fastapi import APIRouter, Depends, HTTPException

from ..auth import current_user
from ..models import Product
from ..services import products

router = APIRouter(prefix="/products", tags=["food"])


@router.get("/{barcode}", response_model=Product)
def product_by_barcode(barcode: str, uid: str = Depends(current_user)):
    """Food label step 1: barcode -> product name (Open Food Facts). found=false means 'type the name'."""
    try:
        return products.lookup(barcode)
    except products.BadBarcode as e:
        raise HTTPException(422, str(e))
