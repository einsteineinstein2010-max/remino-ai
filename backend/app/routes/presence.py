"""Online dots: the app pings while open; Family asks who in the circle is online."""
from fastapi import APIRouter, Depends, HTTPException, Response

from ..auth import current_user
from ..db import Store, get_store
from ..services import chat, presence

router = APIRouter(prefix="/presence", tags=["family"])


@router.post("/ping", status_code=204)
def ping(uid: str = Depends(current_user)):
    """The app is open (signing in already marked the user as seen)."""
    return Response(status_code=204)


@router.post("/away", status_code=204)
def away(uid: str = Depends(current_user)):
    """The app went to the background: drop the dot at once instead of after 75 seconds."""
    presence.forget(uid)
    return Response(status_code=204)


@router.get("/family/{fid}", response_model=dict[str, bool])
def family_online(fid: str, uid: str = Depends(current_user), store: Store = Depends(get_store)):
    """{uid: online?} for everyone in the circle. Memory only, so it is free to call often."""
    fam = chat.cached_family(store, fid)   # cached for a minute: no database read on every poll
    if not fam or uid not in fam.members:
        raise HTTPException(404, "Family circle not found")
    return presence.who_is_online(fam.members.keys())
