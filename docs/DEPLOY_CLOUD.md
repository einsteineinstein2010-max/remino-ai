# Run the server in the cloud (the app works without your laptop)

The installed app talks to the Remino server. On your laptop that only works on the same
Wi-Fi. In the cloud it works anywhere: mobile data, any Wi-Fi, laptop off.
Your data is already in Firestore (the cloud), so nothing is lost when you move.

These steps use **Render** (free, no card needed). Time: about 20 minutes.

## 1. Put the backend on GitHub (private)

1. Make a free account at github.com, then **New repository**: name `remino-server`,
   choose **Private**, and create it (no README).
2. In PowerShell:
   ```
   cd "$HOME\Downloads\remino-ai\remino-ai\backend"
   git init
   git add .
   git commit -m "Remino server"
   git branch -M main
   git remote add origin https://github.com/YOUR-NAME/remino-server.git
   git push -u origin main
   ```
   Your `.env` and `serviceAccountKey.json` are NOT uploaded (`.gitignore` skips them). Good:
   secrets go into Render's settings instead (step 3).

## 2. Create the server on Render

1. Sign up at render.com with your GitHub account.
2. **New > Web Service**, pick the `remino-server` repository.
3. Settings:
   - Language / Runtime: **Docker** (it finds the `Dockerfile`)
   - Instance type: **Free**
   - Health check path: `/health`

## 3. Add the settings (Environment)

| Key | Value |
|---|---|
| `STORE` | `firestore` |
| `DEV_AUTH` | `true` |
| `GEMINI_API_KEY` | your Gemini key (from `backend\.env`) |
| `FIREBASE_CREDENTIALS_JSON` | open `backend\serviceAccountKey.json` in Notepad, Ctrl+A, Ctrl+C, paste the whole thing |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID` | only if WhatsApp is set up; otherwise leave them out (demo mode) |

Click **Create Web Service**. The first build takes 5-10 minutes. When it says **Live**, you get
an address like `https://remino-server.onrender.com`. Open `https://...onrender.com/health` in a
browser: it should show `"status":"ok"` and `"store":"firestore"`.

## 4. Point the app at it (no new build needed)

In the app: **Profile > Server**, type the Render address, tap **Test connection**, then
**Save address**. Done: the app now works on mobile data and any Wi-Fi.

(To make it the default for future builds, also put it in `mobile\src\config.js`:
`export const API_URL = 'https://remino-server.onrender.com';`)

## Good to know

- **Free plan sleeps** after 15 minutes without use. The next request wakes it in about 50 seconds,
  so open the app a minute before a demo. Phone alerts and alarms do not need the server: they
  are set on the phone and ring even while the server sleeps.
- WhatsApp reminders are sent by the server, so they only go out while it is awake. For always-on
  WhatsApp, use a paid instance (or a free uptime pinger that opens `/health` every 10 minutes).
- `DEV_AUTH=true` means anyone who knows the address could use the app as a dev user. Fine for a
  hackathon demo; turn on Firebase sign-in (`DEV_AUTH=false`) before sharing it widely.
- After changing the server code: `git add . ; git commit -m "update" ; git push`. Render rebuilds by itself.
