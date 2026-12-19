# Setup: real scanning and Firebase (sign-in + saved data)

## A. Real scanning (pick one; the backend uses the first that is set up)
Order when `AI_PROVIDER=auto`: Claude -> Gemini -> offline Tesseract -> sample data.

### A1. Gemini (free key, recommended)
1. https://aistudio.google.com -> sign in with a Google account -> **Get API key** -> Create API key.
2. `backend/.env`:  `GEMINI_API_KEY=your-key` (no quotes, no spaces).
3. Restart the server and open http://localhost:8000/ai/check . Expect `"ok": true`.
   - "Model not found": set `GEMINI_MODEL` in `.env` to a current Flash model name (see Google's models page).
   - "Free limit reached": wait a minute. Free limits change; check Google's rate-limit page.
4. `GET /health` should show `"ai":"gemini"`.
Note: free-tier data may be used by Google to improve its products. Do not scan private documents you would not want shared.

### A2. Claude (paid, Anthropic)
`ANTHROPIC_API_KEY=sk-ant-...` in `.env`. Check at `/ai/check`.

### A3. Offline backup (Tesseract: free, no key, no internet)
1. Install Tesseract (Windows): https://github.com/UB-Mannheim/tesseract/wiki . In the installer tick **Tamil** under
   "Additional language data" if you want Tamil.
2. `pip install -r requirements-offline.txt` (inside the backend venv).
3. Restart; `/ai/check` should say "Tesseract ... found". It is used automatically if Gemini/Claude fail or are not set.
4. It only finds dates and nearby words. Every result is marked "Please check" because it can be wrong
   (day/month order, blurry text). It reads text PDFs only if `pypdf` is installed; scanned PDFs need a photo instead.

The yellow banner on the review screen always says which reader was used.

## B. Firebase: saved data + sign-in
1. https://console.firebase.google.com -> Add project (Analytics off is fine).
2. Build -> **Firestore Database** -> Create database -> choose a region (asia-south1 = Mumbai) -> **Production mode**.
   (Production mode denies direct client access; the backend uses the Admin SDK, which is allowed.)
3. Build -> **Authentication** -> Get started -> Sign-in method -> **Email/Password** -> Enable -> Save.
4. Project settings (gear) -> **Service accounts** -> Generate new private key -> save the file as
   `backend/serviceAccountKey.json`. Never share or commit it.
5. `backend/.env`:
   ```
   STORE=firestore
   GOOGLE_APPLICATION_CREDENTIALS=./serviceAccountKey.json
   ```
6. Project settings -> General -> **Web API Key** -> paste it into `mobile/src/firebaseConfig.js`.
7. Restart the backend (`/health` shows `"store":"firestore"`) and reload the app: the sign-in screen appears.
8. When everyone is on real sign-in, set `DEV_AUTH=false` in `.env` so the `dev:` shortcut (and `/ai/check`) stop working.

Family Circle: each person copies their **ID** from the Family tab; the circle owner pastes it under "Add a member".

Optional: deploy `database/firestore.rules` (Firestore -> Rules tab -> paste -> Publish).

## Known gaps
- The Gemini call and the Firestore store have not been run against the real services by the author; use `/ai/check`
  and check Timeline, Family and Scan after switching. Tesseract mode has been tested only on sample text, not real photos.
- Firebase sign-in uses the REST API (no SDK). Passwords are handled by Firebase, never by this backend.
