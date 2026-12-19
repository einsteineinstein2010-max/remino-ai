# Remino AI - API contracts

Base URL: `http://<laptop-ip>:8000`. Live, interactive docs: `/docs` (FastAPI generates them).
Field definitions live in `backend/app/models.py`. Change a field there first, then update this file and tell the team.

**Auth.** Every endpoint except `/health` needs `Authorization: Bearer <token>`.
- Production: a Firebase ID token.
- Development (`DEV_AUTH=true`): `Bearer dev:<name>`, e.g. `Bearer dev:einstein`.

**Errors** are `{"detail": "message"}` with: 401 not signed in, 403 not allowed, 404 not found (also used
when you may not even know it exists), 413 file too large, 415 wrong file type, 422 invalid input.

## Reminders (Timeline)
| Method | Path | Purpose |
|---|---|---|
| POST | `/reminders` | Create. Body: `ReminderIn`. Default notification offsets are filled by category. |
| GET | `/reminders?status=&category=` | Timeline: own items + shared items of your families, soonest first, undated last. |
| PATCH | `/reminders/{id}` | Change `title`, `due_at`, `status`, `assignee`, `visibility`. Owner and family members (not guests) may edit shared items; only the owner changes `visibility`. |
| DELETE | `/reminders/{id}` | Owner only. 204. |

`ReminderIn`: `title`, `category`, `due_at` (ISO, naive = read in `timezone`), `timezone` (default `Asia/Kolkata`),
`source` (manual/scan/voice/text), `visibility` (private/shared), `family_id`, `assignee`,
`reminder_offsets_min` (minutes before due; optional), `recurrence` (RRULE), `label_type`, `confidence`, `extra`.

## Scanner (two steps, so nothing is saved without approval)
1. `POST /extract` - multipart: `file` (jpeg/png/webp/gif/pdf, max 10 MB), `kind` (auto, timetable, bill, invoice, dairy, notice).
   Returns `{candidates[], mock, warnings[]}`. **Saves nothing.** Each candidate has `title, category, due_at|null,
   date_text, label_type, confidence, source_snippet, extra, needs_review, duplicate_of`.
   `mock: true` means no AI key is set and the candidates are sample data.
2. `POST /extract/confirm` - body `{items: ReminderIn[], skip_duplicates: true}` (items as the user edited them).
   Returns `{created[], skipped_duplicates[]}`. A scanned item with no `due_at` is rejected (422).

`needs_review` is true when the date is missing, confidence is below 0.8, or a food label type is unclear.
The app must make the user look at those items before saving.

## Intelligence
- `GET /radar` -> `RadarItem[]` (`reminder`, `reason`, `urgency`: overdue/today/soon/later). Pending items that are
  overdue, due within 7 days, or warranties/renewals/subscriptions within 60 days.
- `POST /ask` `{question}` -> `{answer, items[]}`. Answers only from saved records. Topic words (warranty, bill, food, exam)
  list that category; anything else returns the radar. No LLM involved, so it is predictable and cheap.

## Family Circle
- `POST /family` `{name}` -> creates a circle; caller becomes owner.
- `GET /family` -> circles you belong to.
- `POST /family/{id}/members` `{uid, role: member|guest}` - owner only.
- `GET /family/{id}/tasks` -> shared items of that circle (private items never appear).

## Health
`GET /health` -> `{status, store, dev_auth, ai}` where `ai` is the reader scans use: `anthropic`, `gemini`, `tesseract`
(offline) or `mock` (sample data). Use it to check the phone can reach the server.
`GET /ai/check` (dev only, needs `DEV_AUTH=true`) -> `{provider, ok, detail}`: makes one tiny test call so you can tell
whether your key/model works. `/extract` responses also carry `provider`.

## v0.3 additions

### `POST /extract/text`
Typed or spoken reminder to candidates (saves nothing). Body: `{"text": "Dentist tomorrow 5pm"}`.
Returns the same `ExtractResponse` as `/extract`. `provider` is `gemini`/`anthropic` when an AI key is set,
otherwise `rules` (the built-in reader for today/tomorrow/weekdays/"in 3 days"/times). No date said means `due_at: null`.

### `GET /products/{barcode}`
Food label step 1. Looks the barcode up in Open Food Facts (free, no key; about 15 lookups a minute).
`{"barcode", "found", "name", "brand", "quantity", "image_url", "message"}`. `found: false` means "ask the user for the name".
422 if the barcode is not 8 to 14 digits.

### Reminder fields
- `place`: `{"name", "lat", "lng", "radius_m" (50-5000, default 150), "trigger": "arrive" | "leave"}` for Smart Location.
  A reminder may have a place and no date.
- `recurrence: "FREQ=DAILY"` for habits (one alarm a day; never shown as overdue).
- `assignee`: a member uid of the item's family circle (shared items only).
- New categories: `grocery`, `inventory`, `memory` (lists and notes, no date), `return`, `document`, `vehicle`, `health`, `habit`, `travel`.
- Food labels that print only a packed date and "best before N months" are computed in code: `extra.packed_date + extra.best_before_months`.

### `POST /ask`
Now answers "where is my ...?" from Remino Memory notes (`category: memory`, `extra.note`) before topic lists and the radar.


## v0.15 Monthly budget (private to the owner)
| Method | Path | What it does |
|---|---|---|
| GET | `/budget?month=2026-11` | Limit, spent, left, % used, status (`none`/`ok`/`near`/`over`), days left, per-day allowance, month-end projection, each category, the month's spending, and "where to cut back" tips. `month` defaults to this month. |
| PUT | `/budget` | `{monthly_limit, limits: {food: 3000, ...}, alert_at: 80}`. `monthly_limit: 0` turns the budget off; a category limit of 0 removes it. |
| POST | `/budget/expenses` | `{title, amount, category, spent_on?, source: manual|scan}` → `{expense, alerts[], summary}`. `alerts` lists the month or the category moving to `near` or `over`; they also go to WhatsApp when a number is linked. |
| DELETE | `/budget/expenses/{id}` | Returns that month's summary. |
| POST | `/budget/scan` | Photo or PDF of a bill → `{title, amount, spent_on, category, items, warnings}`. Saves nothing; the app shows it for checking. |

Categories: food, groceries, transport, shopping, bills, entertainment, health, education, other.
Tips are rule-based (see `services/budget.py`): over a limit, month-end pace, near a limit, up on last month,
many small spends, subscriptions.

Document Vault photos are kept on the phone only (expo-file-system + AsyncStorage) and never sent to the server.
