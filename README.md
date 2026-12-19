# Remino AI

A mobile AI life manager: scan or type something, the AI finds the dates, **you approve**, and Remino turns it into
reminders, warranty and food-date records, and shared family tasks.

```
mobile/    Expo (React Native) app  - Home/Radar, Timeline, Scan, Family       (Member 2)
backend/   FastAPI - reminders, AI extraction, radar/ask, family, auth          (Member 3)
database/  Firestore + Storage rules, indexes, schema, sample data              (Member 1)
docs/      API contracts, demo script
```

## What works today
- Reminder engine with default notification schedules per category and a chronological Timeline
- Two-step scanner: `/extract` (saves nothing) -> review screen -> `/extract/confirm`
  - never guesses a date; uncertain items must be checked by the user; probable duplicates are caught
  - warranty end = purchase date + period, calculated in code; food records label type (use-by/best-before) only
  - **works without an API key** (labelled sample data) so you can demo the whole flow immediately
- Radar and "What am I forgetting?" answered from saved records only
- Family Circle: private by default, shared items visible to members, guests read-only, rules enforced on the server
- Local notifications on the phone, re-synced after every change, plus a 5-second test button
- Firestore security rules (clients cannot write directly)

## Run the backend
```bash
cd backend
python -m venv .venv && source .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env                                   # set ANTHROPIC_API_KEY for real scanning
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
pytest -q                                              # run the tests
```
Open http://localhost:8000/docs to try every endpoint. `GET /health` shows whether AI is `configured` or `mock`.
Set `STORE=firestore` (plus Firebase credentials) to use Firestore instead of memory.

## Run the app
```bash
cd mobile
npm install
# edit src/config.js: set API_URL to your laptop's Wi-Fi IP, e.g. http://192.168.1.23:8000
npx expo start          # scan the QR code with Expo Go on your Android phone
```
Phone and laptop must be on the same Wi-Fi, and the laptop firewall must allow port 8000.
Notifications fire in Expo Go for local alerts; test on the real phone early (battery saver can block them).

## Honest status
Written without access to a package registry, so **I could not install or run everything here**. Verified: all Python
compiles; extraction, radar, duplicate detection, warranty maths, visibility rules and the date parser were run directly
and pass. **Not yet run:** the FastAPI HTTP tests (`pytest -q`), the Expo app on a device, and the Firestore store against
a live project. Expect small fixes on first run (package versions in `mobile/package.json` especially).

## Next steps (owners)
- **Member 1:** deploy rules/indexes, test them in the emulator, run backend with `STORE=firestore`, tick `database/SCHEMA.md` checklist
- **Member 2:** Firebase sign-in screen (replace `getToken()` in `mobile/src/api.js`), Tamil/English strings, polish screens
- **Member 3:** run `pytest -q`, try `/extract` with real timetable/milk/invoice photos and tune the prompt in
  `backend/app/services/extraction.py`, add a server-side check of Firebase token expiry handling
- **Everyone:** keep `docs/API_CONTRACTS.md` in sync; rehearse `docs/DEMO_SCRIPT.md` on a real phone

---

## Run it (quick start)

**1. Backend** (Python 3.11+)

```
cd backend
pip install -r requirements.txt
cp .env.example .env                   # leave the keys empty to use sample data
uvicorn app.main:app --reload --port 8000
```

Open http://localhost:8000/health to check it. With `GEMINI_API_KEY` empty, scanning returns sample data;
add a free key from https://aistudio.google.com to get real AI reading. Tests: `python -m pytest -q`.

**2. Mobile app** (Node 18+)

```
cd mobile
npm install
cp src/config.example.js src/config.js
cp src/firebaseConfig.example.js src/firebaseConfig.js
npx expo start
```

Edit `src/config.js` so `API_URL` points at your backend (see the comments in that file).
`config.js`, `firebaseConfig.js` and `.env` are git-ignored on purpose: never commit real keys.
To build an installable Android APK: see `docs/BUILD_APK.md`.

**What is where:** `backend/` FastAPI server, `mobile/` Expo / React Native app, `database/` Firestore rules and schema,
`docs/` setup guides, `demo/` sample images for trying the scanner, `tools/` logo and sound generators.
