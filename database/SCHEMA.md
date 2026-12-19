# Remino AI - Database schema (Firestore)

Owner: Member 1. The backend's `app/models.py` is the source of truth for field names;
keep this file in sync with it.

## Principles
- Every document has an **owner** (a Firebase Auth `uid`). Sharing is explicit.
- **Private by default.** A reminder is only visible to family members when
  `visibility == "shared"` AND `family_id` is set.
- AI-extracted data keeps `source`, `confidence` and `confirmed`. An uncertain guess is
  never stored as a confirmed date.
- Times are stored as ISO-8601 with a separate IANA `timezone` (default `Asia/Kolkata`).
- Mobile app -> FastAPI -> Firestore. Clients do not write Firestore directly (see rules).

## Collections

### `reminders`  (the shared reminder engine; tasks, bills, exams, food dates, warranties)
| Field | Type | Notes |
|---|---|---|
| id | string | document id |
| owner | string | uid |
| title | string | |
| category | string | task, exam, assignment, bill, subscription, appointment, food_expiry, warranty, renewal, event, other |
| due_at | timestamp/ISO | null only for undated manual items |
| timezone | string | IANA name |
| status | string | pending, done, dismissed |
| source | string | manual, scan, voice, text |
| confidence | number? | 0-1, for AI-extracted items |
| confirmed | bool | user approved the extracted details |
| visibility | string | private, shared |
| family_id | string? | set when shared |
| assignee | string? | uid, for shared tasks |
| reminder_offsets_min | number[] | minutes before due_at to notify |
| recurrence | string? | RRULE, e.g. `FREQ=MONTHLY` |
| label_type | string? | food only: use_by, expiry, best_before |
| extra | map | amount, product, model, purchase_date, warranty_months... |
| created_at | timestamp | |

### `family_circles`
| Field | Type | Notes |
|---|---|---|
| id, name, owner | string | |
| members | map<uid, role> | role: owner, member, guest |
| member_uids | string[] | duplicate of `members` keys, used for `array-contains` queries |

Guests can read shared items but not edit. Only the owner adds members.

### `users`
`uid`, `name`, `locale` (`en`/`ta`), `timezone`, `fcm_token`, `preferences`.

### Phase 3+ collections (created when the feature is built)
`documents` (file metadata + extracted fields + storage path), `bills`, `products`
(food + assets), `warranties`, `subscriptions`, `memory_items` (user-approved facts),
`locations`, `notifications` (schedule + delivery status), `audit_logs` (shared-data changes).

> Note: for the hackathon MVP, bills, food, warranties and tasks are all stored in
> `reminders` using `category` and `extra`. Split them into their own collections only if
> a feature needs fields that do not fit.

## Storage layout
`users/{uid}/documents/{file}` - scans, invoices, product photos. Owner-only, images/PDF, max 10 MB.

## Security checklist for Member 1
- [ ] Deploy `firestore.rules`, `storage.rules`, `firestore.indexes.json` (`firebase deploy`)
- [ ] Test rules in the emulator: a second user cannot read another user's private reminder
- [ ] Test: a family member can read shared reminders; a non-member cannot
- [ ] Test: no client can write `reminders` directly
- [ ] Run the backend with `STORE=firestore` and verify every endpoint in `docs/API_CONTRACTS.md`
  (the Firestore store in `backend/app/db.py` has not been run against a live project yet)
