"""Optional WhatsApp number: check it with a one-time code, then reminders also go to WhatsApp."""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException

from ..auth import current_user
from ..config import settings
from ..db import Store, get_store
from ..models import PhoneStart, PhoneVerify, Profile, WhatsAppPrefs
from ..services import notifier, otp, whatsapp

router = APIRouter(tags=["whatsapp"])


@router.post("/me/phone/start")
def phone_start(body: PhoneStart, uid: str = Depends(current_user)):
    """Send a 6-digit code to this number on WhatsApp."""
    phone = whatsapp.normalize_phone(body.phone)
    if not phone:
        raise HTTPException(422, "Enter a 10-digit mobile number, or +country code and number.")
    try:
        code = otp.new_code(uid, phone)
    except otp.OtpError as e:
        raise HTTPException(429, str(e))
    out = {"sent_to": whatsapp.mask(phone), "expires_in": int(otp.TTL.total_seconds()), "demo": not whatsapp.configured()}
    if whatsapp.configured():
        try:
            whatsapp.send_otp(phone, code)
        except whatsapp.SendError as e:
            raise HTTPException(502, str(e))
    elif settings.DEV_AUTH:
        out["dev_code"] = code   # demo mode only: WhatsApp is not connected, so show the code in the app
    return out


@router.post("/me/phone/verify", response_model=Profile)
def phone_verify(body: PhoneVerify, uid: str = Depends(current_user), store: Store = Depends(get_store)):
    try:
        phone = otp.check(uid, body.code)
    except otp.OtpError as e:
        raise HTTPException(422, str(e))
    p = store.get_profile(uid)
    p.phone, p.phone_verified = phone, True
    p.wa_reminders = p.wa_routines = True
    now = datetime.now(timezone.utc)
    notifier.record(p, "Your number is connected. Remino reminders will also come here.", "demo" if not whatsapp.configured() else "info", now)
    return store.save_profile(p)


@router.delete("/me/phone", response_model=Profile)
def phone_remove(uid: str = Depends(current_user), store: Store = Depends(get_store)):
    p = store.get_profile(uid)
    p.phone, p.phone_verified, p.wa_outbox = None, False, []
    return store.save_profile(p)


@router.patch("/me/whatsapp", response_model=Profile)
def whatsapp_prefs(body: WhatsAppPrefs, uid: str = Depends(current_user), store: Store = Depends(get_store)):
    p = store.get_profile(uid)
    if body.reminders is not None:
        p.wa_reminders = body.reminders
    if body.routines is not None:
        p.wa_routines = body.routines
    return store.save_profile(p)


@router.post("/me/whatsapp/test", response_model=Profile)
def whatsapp_test(uid: str = Depends(current_user), store: Store = Depends(get_store)):
    """Send one sample reminder to check that messages arrive."""
    p = store.get_profile(uid)
    if not (p.phone and p.phone_verified):
        raise HTTPException(422, "Add and check your WhatsApp number first.")
    now = datetime.now(timezone.utc)
    text = "Test from Remino: this is how your reminders will look."
    status = notifier.deliver(p, text, now)
    notifier.record(p, text, status, now)
    store.save_profile(p)
    if status.startswith("failed"):
        raise HTTPException(502, status[8:])
    return p
