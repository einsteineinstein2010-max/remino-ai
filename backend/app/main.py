"""Remino AI backend. Run from the backend/ folder:

    uvicorn app.main:app --reload --host 0.0.0.0 --port 8000

Interactive API docs: http://localhost:8000/docs
"""
import logging

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .config import settings
from .routes import assistant, budget, chat, comments, extract, family, phone, places, presence, products, profile, reminders, subscriptions
from .services import extraction, whatsapp

app = FastAPI(title="Remino AI API", version="0.15.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # tighten for production
    allow_methods=["*"],
    allow_headers=["*"],
)



@app.exception_handler(Exception)
async def _server_error(request: Request, exc: Exception):
    """An unexpected error: log the full traceback (Render > Logs) and tell the app what went wrong,
    instead of a bare "500", so the message on the phone says where to look."""
    logging.getLogger("remino").exception("Server error on %s %s", request.method, request.url.path)
    reason = f"{type(exc).__name__}: {exc}".replace("\n", " ")[:220]
    return JSONResponse(status_code=500, content={"detail": f"Server error on {request.url.path}. {reason}"})


app.include_router(reminders.router)
app.include_router(extract.router)
app.include_router(assistant.router)
app.include_router(family.router)
app.include_router(products.router)
app.include_router(profile.router)
app.include_router(places.router)
app.include_router(subscriptions.router)
app.include_router(phone.router)
app.include_router(budget.router)
app.include_router(chat.router)
app.include_router(comments.router)
app.include_router(presence.router)


@app.on_event("startup")
async def _whatsapp_loop():
    """Every 5 minutes: send due reminders to users who added a WhatsApp number."""
    if not settings.WHATSAPP_SCHEDULER:
        return
    import asyncio
    import logging

    from .db import get_store
    from .services import notifier

    async def loop():
        while True:
            # Each pass reads every reminder of every WhatsApp user from Firestore, so it only runs
            # when WhatsApp can really send (not in demo mode), and every 5 minutes (alerts up to
            # 90 minutes late are still sent, so none are missed). This keeps Firestore reads low.
            if whatsapp.configured():
                try:
                    await asyncio.to_thread(notifier.run_once, get_store())
                except Exception:  # keep the loop alive whatever happens
                    logging.getLogger("remino.whatsapp").exception("WhatsApp pass failed")
            await asyncio.sleep(300)

    asyncio.get_event_loop().create_task(loop())


@app.get("/health", tags=["meta"])
def health():
    return {
        "status": "ok",
        "store": settings.STORE,
        "dev_auth": settings.DEV_AUTH,
        # which reader scans use: anthropic | gemini | tesseract | mock (sample data)
        "ai": extraction.active_provider(),
        "whatsapp": "connected" if whatsapp.configured() else "demo",
    }
