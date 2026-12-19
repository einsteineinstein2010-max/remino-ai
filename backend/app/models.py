"""Shared data models. These are the API contract (see docs/API_CONTRACTS.md)."""
from __future__ import annotations

from datetime import datetime
from typing import Literal, Optional

import re

from pydantic import BaseModel, Field, field_validator

Category = Literal[
    "task", "exam", "assignment", "bill", "subscription", "appointment",
    "food_expiry", "warranty", "renewal", "event", "other",
    # My Life sections (added in v0.3)
    "grocery",      # shopping-list item, usually no date
    "inventory",    # something the household has in stock, usually no date
    "return",       # last day to return a purchase
    "document",     # passport, licence, certificate renewals
    "vehicle",      # insurance, PUC, service
    "health",       # medicine refills, check-ups
    "habit",        # daily routine (recurrence FREQ=DAILY)
    "travel",       # trips, tickets, check-in
    "memory",       # a note to remember ("passport is in the blue file"), no date
]
Status = Literal["pending", "done", "dismissed"]
Visibility = Literal["private", "shared"]
LabelType = Literal["use_by", "expiry", "best_before"]

# Default reminder lead times (minutes before due) per category.
DEFAULT_OFFSETS: dict[str, list[int]] = {
    "exam": [7 * 1440, 1440, 120],
    "assignment": [2 * 1440, 1440, 120],
    "bill": [3 * 1440, 1440],
    "subscription": [3 * 1440, 1440],
    "food_expiry": [2 * 1440, 1440],
    "warranty": [30 * 1440, 7 * 1440],
    "renewal": [30 * 1440, 7 * 1440],
    "appointment": [1440, 60],
    "health": [1440, 60],
    "return": [2 * 1440, 1440],
    "document": [30 * 1440, 7 * 1440],
    "vehicle": [15 * 1440, 3 * 1440],
    "travel": [1440, 180],
    "habit": [0],
    "grocery": [],
    "inventory": [],
    "memory": [],
}

TriggerOn = Literal["arrive", "leave"]

WEEKDAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"]
RECURRENCE_WEEKLY = re.compile(r"FREQ=WEEKLY;BYDAY=(MO|TU|WE|TH|FR|SA|SU)(,(MO|TU|WE|TH|FR|SA|SU)){0,6}")


class Place(BaseModel):
    """Smart Location: remind when the phone arrives at (or leaves) this place."""
    name: str = Field(..., min_length=1, max_length=60)
    lat: float = Field(..., ge=-90, le=90)
    lng: float = Field(..., ge=-180, le=180)
    radius_m: int = Field(150, ge=50, le=5000)
    trigger: TriggerOn = "arrive"
    address: Optional[str] = Field(None, max_length=160)


class PlaceHit(BaseModel):
    """One place search result."""
    name: str
    address: str = ""
    lat: float
    lng: float
    distance_m: Optional[int] = None
    kind: Optional[str] = None             # shop, supermarket, school... (OpenStreetMap type)


class Candidate(BaseModel):
    """One item the AI found in a document. NOT saved until the user confirms."""
    title: str
    category: Category = "other"
    due_at: Optional[datetime] = None          # None => AI could not read a date
    date_text: Optional[str] = None            # the date exactly as printed
    label_type: Optional[LabelType] = None     # food only: use-by / expiry / best-before
    confidence: float = Field(0.0, ge=0, le=1)
    source_snippet: Optional[str] = None       # text the AI based this on
    extra: dict = Field(default_factory=dict)  # amount, product, model, warranty_months...
    needs_review: bool = True
    duplicate_of: Optional[str] = None         # id of an existing reminder, if suspected


class ExtractResponse(BaseModel):
    candidates: list[Candidate]
    mock: bool = False                         # True when no AI is configured (sample data)
    provider: str = "mock"                     # anthropic | gemini | tesseract | mock
    warnings: list[str] = Field(default_factory=list)
    reply: Optional[str] = None                # a friendly answer when the text was small talk ("hi")


class ListItem(BaseModel):
    name: str
    quantity: Optional[str] = None


class ListScanResponse(BaseModel):
    items: list[ListItem]
    provider: str = "mock"
    mock: bool = False
    warnings: list[str] = Field(default_factory=list)


class ReminderIn(BaseModel):
    title: str
    category: Category = "task"
    due_at: Optional[datetime] = None
    timezone: str = "Asia/Kolkata"
    source: str = "manual"                     # manual | scan | voice | text
    visibility: Visibility = "private"
    family_id: Optional[str] = None
    assignee: Optional[str] = None
    reminder_offsets_min: Optional[list[int]] = None  # defaults by category
    recurrence: Optional[str] = None           # FREQ=DAILY, or FREQ=WEEKLY;BYDAY=MO,WE (routines)
    label_type: Optional[LabelType] = None
    confidence: Optional[float] = None
    confirmed: bool = True                     # user-approved (manual entries are)
    place: Optional[Place] = None              # Smart Location trigger
    extra: dict = Field(default_factory=dict)  # note, amount, barcode, brand, quantity, routine start/end...

    @field_validator("recurrence")
    @classmethod
    def _check_recurrence(cls, v: Optional[str]) -> Optional[str]:
        if v is None or v == "FREQ=DAILY" or RECURRENCE_WEEKLY.fullmatch(v):
            return v
        raise ValueError("recurrence must be FREQ=DAILY or FREQ=WEEKLY;BYDAY=MO,TU,... (days MO TU WE TH FR SA SU)")


class Reminder(ReminderIn):
    id: str
    owner: str
    status: Status = "pending"
    created_at: datetime
    reminder_offsets_min: list[int] = Field(default_factory=list)


class ReminderPatch(BaseModel):
    title: Optional[str] = None
    due_at: Optional[datetime] = None
    status: Optional[Status] = None
    assignee: Optional[str] = None
    visibility: Optional[Visibility] = None
    place: Optional[Place] = None
    amount: Optional[float] = Field(None, ge=0, le=100_000_000)  # amount to pay; 0 clears it (kept in extra.amount)


class ConfirmRequest(BaseModel):
    items: list[ReminderIn]
    skip_duplicates: bool = True


class ConfirmResponse(BaseModel):
    created: list[Reminder]
    skipped_duplicates: list[str]


class TextExtractRequest(BaseModel):
    """A typed or spoken sentence, e.g. 'Pay EB bill next Friday' or 'Dentist tomorrow 5pm'."""
    text: str = Field(..., min_length=2, max_length=2000)


class Product(BaseModel):
    """Result of a barcode lookup (Open Food Facts)."""
    barcode: str
    found: bool
    name: Optional[str] = None
    brand: Optional[str] = None
    quantity: Optional[str] = None
    image_url: Optional[str] = None
    source: str = "openfoodfacts"
    message: Optional[str] = None


class AskRequest(BaseModel):
    question: str


class RadarItem(BaseModel):
    reminder: Reminder
    reason: str
    urgency: Literal["overdue", "today", "soon", "later"]


class AskHint(BaseModel):
    label: str            # "See 3 undone tasks from earlier"
    question: str         # sent to /ask when tapped


class AskResponse(BaseModel):
    answer: str
    items: list[RadarItem]
    hints: list[AskHint] = Field(default_factory=list)   # at most 2 one-line follow-ups


class ScorePart(BaseModel):
    label: str
    points: int                    # points taken off the score


class LifeScore(BaseModel):
    """Life Admin Score: how up to date the user's own records are (illustrative, 0-100)."""
    score: int
    tasks_done: int
    tasks_total: int               # tasks/exams/events that were due in the last 30 days
    bills_paid: int
    bills_total: int               # bills and subscriptions due in the last 60 days
    pending_deadlines: int         # due in the next 7 days
    overdue: int
    documents_expiring: int        # documents, renewals, vehicle papers in the next 30 days
    products_attention: int        # food near its date, warranties and return windows ending
    deductions: list[ScorePart] = Field(default_factory=list)
    tips: list[str] = Field(default_factory=list)
    note: str = "Illustrative score based only on what you saved in Remino. Not a measure of personal worth or reliability."


class SubSummary(BaseModel):
    """Subscription & Free Trial Tracker totals."""
    monthly_total: int             # rupees per month for paid subscriptions (weekly/yearly converted)
    yearly_total: int
    active: int                    # paid subscriptions
    trials: int                    # free trials running
    trials_after: int              # what the trials would cost per month if all were kept
    due_this_week: list[str] = Field(default_factory=list)  # ids renewing or ending within 7 days
    cancelled: int = 0


class SubAction(BaseModel):
    action: Literal["renewed", "keep", "cancel"]


class Suggestion(BaseModel):
    """Remino Radar prediction: something the user may forget, worked out from their records."""
    id: str                        # stable, so the app can remember a dismissal
    kind: Literal["pattern", "yearly", "renewal", "deadline", "prepare", "warranty"]
    title: str                     # "Your mobile recharge usually happens around the 20th."
    detail: str                    # "Add a reminder for 20 Dec?"
    category: Category = "other"
    reminder_id: Optional[str] = None      # the saved item it is about, if any
    suggested: Optional[ReminderIn] = None  # a reminder the user can add with one tap


class FamilyCreate(BaseModel):
    name: str


class MemberAdd(BaseModel):
    uid: str
    role: Literal["member", "guest"] = "member"


class Family(BaseModel):
    id: str
    name: str
    owner: str
    members: dict[str, str]                    # uid -> role (owner/member/guest)


# ------------------------------------------------------------------ profile
class Profile(BaseModel):
    """Name and photo (shown to family members), plus the routine streak."""
    uid: str
    display_name: Optional[str] = None
    photo: Optional[str] = None                # small JPEG as a data URI (the app resizes it to 256 px)
    streak: int = 0                            # routines kept in a row; a "No" resets it to 0
    best_streak: int = 0
    routines_done: int = 0
    checkins: dict[str, bool] = Field(default_factory=dict)  # "<routine id>:<YYYY-MM-DD>" -> kept it?
    # WhatsApp (optional). The number is never shown to family members.
    phone: Optional[str] = None                # E.164, e.g. +919876543210, set only after OTP check
    phone_verified: bool = False
    wa_reminders: bool = True                  # send reminder alerts to WhatsApp
    wa_routines: bool = True                   # send routine start alerts to WhatsApp
    wa_outbox: list[dict] = Field(default_factory=list)  # last 20 messages: {at, text, status}
    push_tokens: list[str] = Field(default_factory=list)  # Expo push tokens of this person's phones (chat alerts)


MAX_PHOTO_CHARS = 200_000


class PhoneStart(BaseModel):
    phone: str = Field(..., min_length=8, max_length=20)


class PhoneVerify(BaseModel):
    code: str = Field(..., min_length=4, max_length=8)


class WhatsAppPrefs(BaseModel):
    reminders: Optional[bool] = None
    routines: Optional[bool] = None


class ProfileUpdate(BaseModel):
    display_name: Optional[str] = Field(None, max_length=30)
    photo: Optional[str] = None                # "" removes the photo

    @field_validator("display_name")
    @classmethod
    def _name(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return v
        v = " ".join(v.split())
        if not v:
            raise ValueError("Name cannot be empty")
        return v

    @field_validator("photo")
    @classmethod
    def _photo(cls, v: Optional[str]) -> Optional[str]:
        if v in (None, ""):
            return v
        if not re.fullmatch(r"data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+", v[:60] + v[60:].replace("\n", "")):
            raise ValueError("Photo must be a base64 image data URI")
        if len(v) > MAX_PHOTO_CHARS:
            raise ValueError("Photo is too large. Pick a smaller picture.")
        return v


class PublicProfile(BaseModel):
    display_name: Optional[str] = None
    photo: Optional[str] = None


class CheckinRequest(BaseModel):
    routine_id: str
    date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")  # the day the routine happened (phone's local date)
    done: bool


class CheckinResponse(BaseModel):
    streak: int
    best_streak: int
    routines_done: int
    already_answered: bool = False
    point: bool = False          # True when this answer added today's streak point


# ---------------------------------------------------------------- monthly budget (v0.15)
BudgetCat = Literal["food", "groceries", "transport", "shopping", "bills", "entertainment", "health", "education", "other"]
BUDGET_CATS: dict[str, str] = {
    "food": "Food & dining", "groceries": "Groceries", "transport": "Transport", "shopping": "Shopping",
    "bills": "Bills & recharge", "entertainment": "Entertainment", "health": "Health", "education": "Education",
    "other": "Other",
}


class Budget(BaseModel):
    """One person's monthly budget. The same limits apply every month until changed."""
    uid: str
    monthly_limit: float = 0                    # 0 = not set yet
    limits: dict[str, float] = Field(default_factory=dict)  # optional limit per category
    alert_at: int = 80                          # warn when this % of a limit is used


class BudgetIn(BaseModel):
    monthly_limit: float = Field(..., ge=0, le=100_000_000)
    limits: dict[BudgetCat, float] = Field(default_factory=dict)
    alert_at: int = Field(80, ge=50, le=95)

    @field_validator("limits")
    @classmethod
    def _limits(cls, v: dict) -> dict:
        out = {}
        for k, amount in (v or {}).items():
            if amount is None or amount <= 0:
                continue  # 0 or empty removes the category limit
            if amount > 100_000_000:
                raise ValueError("Category limit is too large")
            out[k] = float(amount)
        return out


class Expense(BaseModel):
    """Money spent: typed in, or read from a photo of a bill and approved by the user."""
    id: str
    owner: str
    title: str
    amount: float
    category: BudgetCat = "other"
    spent_on: str                               # YYYY-MM-DD (the user's local day)
    source: Literal["manual", "scan"] = "manual"
    created_at: datetime


class ExpenseIn(BaseModel):
    title: str = Field(..., min_length=1, max_length=60)
    amount: float = Field(..., gt=0, le=10_000_000)
    category: BudgetCat = "other"
    spent_on: Optional[str] = Field(None, pattern=r"^\d{4}-\d{2}-\d{2}$")  # default: today (India time)
    source: Literal["manual", "scan"] = "manual"

    @field_validator("title")
    @classmethod
    def _title(cls, v: str) -> str:
        v = " ".join(v.split())
        if not v:
            raise ValueError("Add what it was for")
        return v


class BudgetLine(BaseModel):
    key: str
    label: str
    spent: float
    limit: Optional[float] = None
    left: Optional[float] = None                # negative when over
    pct: Optional[int] = None                   # % of the limit used
    share: int = 0                              # % of this month's spending
    status: Literal["none", "ok", "near", "over"] = "none"
    count: int = 0


class BudgetTip(BaseModel):
    """'Where to cut back': one rule-based suggestion, with the numbers it came from."""
    kind: Literal["over", "near", "pace", "rise", "small", "subscriptions", "biggest"]
    title: str
    detail: str
    category: Optional[str] = None
    save: Optional[float] = None                # rupees this would save, when it can be worked out


class BudgetAlert(BaseModel):
    level: Literal["near", "over"]
    scope: str                                  # "total" or a category key
    text: str


class BudgetSummary(BaseModel):
    month: str                                  # YYYY-MM
    label: str                                  # November 2026
    is_current: bool
    monthly_limit: float
    alert_at: int
    limits: dict[str, float]
    spent: float
    left: Optional[float] = None
    pct: Optional[int] = None
    status: Literal["none", "ok", "near", "over"] = "none"
    days_left: int = 0                          # days left in the month, today included
    per_day: Optional[float] = None             # what can be spent a day and still stay within budget
    projected: Optional[float] = None           # month-end spending at the current pace
    last_month_spent: float = 0
    categories: list[BudgetLine]
    expenses: list[Expense]
    tips: list[BudgetTip]


class ExpenseResult(BaseModel):
    expense: Expense
    alerts: list[BudgetAlert]
    summary: BudgetSummary


class ReceiptScan(BaseModel):
    """What a photo of a bill says. Nothing is saved until the user approves it."""
    title: Optional[str] = None                 # shop or what it was for
    amount: Optional[float] = None              # the total paid
    spent_on: Optional[str] = None              # YYYY-MM-DD printed on the bill
    category: BudgetCat = "other"
    items: list[str] = Field(default_factory=list)
    provider: str
    mock: bool = False
    warnings: list[str] = Field(default_factory=list)


# ---------------------------------------------------------------- family chat (v0.19)
class ChatMessage(BaseModel):
    """One message in a family circle's chat. Everyone in the circle sees it."""
    id: str
    family_id: str
    sender: str
    kind: Literal["text", "image", "video", "voice", "item", "file", "location"] = "text"
    text: str = ""                              # the message, or a caption under a photo or video
    media_id: Optional[str] = None
    mime: Optional[str] = None
    size: int = 0
    duration_s: Optional[float] = None          # voice notes and videos
    created: str                                # ISO time in UTC; sorts as text
    deleted: bool = False
    # v0.21
    updated: Optional[str] = None               # last change (new, reaction, delete); the app asks for changes after a time
    reply_to: Optional[str] = None              # id of the message this answers
    reply: Optional[dict] = None                # a short copy of it: {sender, kind, text}
    reactions: dict[str, str] = Field(default_factory=dict)  # uid -> emoji (one each)
    item: Optional[dict] = None                 # a shared Remino item: {id, title, category, due_at, amount, status, visibility}
    bot: bool = False                           # written by Remino (sender "remino")
    # v0.22
    file_name: Optional[str] = None             # kind "file": the document's name (bill.pdf)
    location: Optional[dict] = None             # kind "location": {lat, lng, label}


class ChatOut(ChatMessage):
    url: Optional[str] = None                   # signed link to the photo, video or voice note (6 hours)


class ChatPlace(BaseModel):
    lat: float = Field(..., ge=-90, le=90)
    lng: float = Field(..., ge=-180, le=180)
    label: str = Field("", max_length=120)      # "Home", or the street name


class ChatText(BaseModel):
    text: str = Field("", max_length=2000)
    reply_to: Optional[str] = None
    item_id: Optional[str] = None               # share one of your reminders, bills or tasks
    location: Optional[ChatPlace] = None        # share where you are (or a place you picked)

    @field_validator("text")
    @classmethod
    def _text(cls, v: str) -> str:
        return v.strip()   # empty is fine when sharing an item; the route checks


class MediaMeta(BaseModel):
    id: str
    family_id: str
    owner: str
    mime: str
    size: int
    chunks: int
    created: str
    name: Optional[str] = None                  # documents keep their file name for downloading


class ChatReact(BaseModel):
    emoji: str = Field(..., min_length=1, max_length=8)


class ChatRead(BaseModel):
    upto: str = Field(..., min_length=10, max_length=40)   # the newest message time you have seen


class ChatState(BaseModel):
    typing: list[str] = Field(default_factory=list)        # uids typing right now (not you)
    reads: dict[str, str] = Field(default_factory=dict)    # uid -> newest message time they have seen


class ChatLast(BaseModel):
    sender: str
    kind: str
    text: str = ""
    created: str


class ChatThread(BaseModel):
    """One row in the chat list: the family group, or a private chat with one member."""
    thread: str                                  # "family", or the other person's uid
    name: str
    photo: Optional[str] = None
    group: bool = False
    members: int = 0
    last: Optional[ChatLast] = None
    unread: int = 0


class Comment(BaseModel):
    """A comment on a shared family item ("Paid it", "Buy the blue one")."""
    id: str
    reminder_id: str
    author: str
    text: str
    created: str                                 # ISO time in UTC; sorts as text


class CommentIn(BaseModel):
    text: str = Field(..., min_length=1, max_length=1000)

    @field_validator("text")
    @classmethod
    def _text(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("Write a comment")
        return v


class PushToken(BaseModel):
    token: str = Field(..., min_length=10, max_length=200)
