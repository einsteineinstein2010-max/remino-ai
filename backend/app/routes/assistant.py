from fastapi import APIRouter, Depends, HTTPException

from ..auth import current_user
from ..config import settings
from ..db import Store, get_store
from ..models import AskRequest, AskResponse, LifeScore, RadarItem, Suggestion
from ..services import extraction
from ..services import chat, demo, predict, score, smalltalk
from ..services import radar as radar_service

router = APIRouter(tags=["intelligence"])


@router.get("/ai/check")
def ai_check():
    """Dev helper: open http://localhost:8000/ai/check in a browser to test the scan setup.
    Makes one tiny test call to the configured provider. Disabled when DEV_AUTH is off."""
    if not settings.DEV_AUTH:
        raise HTTPException(404, "Not found")
    return extraction.check_provider()


@router.get("/radar", response_model=list[RadarItem])
def radar(uid: str = Depends(current_user), store: Store = Depends(get_store)):
    """Remino Radar: overdue, due today and due soon, built from saved records."""
    return radar_service.radar(store.list_reminders(uid))


@router.post("/ask", response_model=AskResponse)
def ask(body: AskRequest, uid: str = Depends(current_user), store: Store = Depends(get_store)):
    """'What am I forgetting?' and simple record lookups ('when does my laptop warranty expire?').
    Small talk ("hi", "thanks", "who are you") gets a friendly answer instead."""
    if smalltalk.kind(body.question):
        items = radar_service.radar(store.list_reminders(uid))
        status = smalltalk.status_line(sum(i.urgency == "overdue" for i in items), sum(i.urgency == "today" for i in items))
        name = getattr(chat.cached_profile(store, uid), "display_name", None)
        return AskResponse(answer=smalltalk.reply(body.question, "ask", name, status), items=[])
    return radar_service.ask(body.question, store.list_reminders(uid))


@router.get("/radar/suggestions", response_model=list[Suggestion])
def radar_suggestions(uid: str = Depends(current_user), store: Store = Depends(get_store)):
    """Remino Radar predictions: what you might forget, from patterns in your own records."""
    return predict.predict(store.list_reminders(uid))


@router.get("/score", response_model=LifeScore)
def life_score(uid: str = Depends(current_user), store: Store = Depends(get_store)):
    """Life Admin Score (illustrative, 0-100) with what lowers it and how to fix it."""
    return score.life_score(store.list_reminders(uid))


@router.post("/dev/demo-data")
def demo_data(uid: str = Depends(current_user), store: Store = Depends(get_store)):
    """Dev only: add sample history (past recharges, last year's insurance...) so the
    hackathon demo can show Radar predictions and the score. Disabled when DEV_AUTH is off."""
    if not settings.DEV_AUTH:
        raise HTTPException(404, "Not found")
    return {"added": demo.seed(store, uid)}
