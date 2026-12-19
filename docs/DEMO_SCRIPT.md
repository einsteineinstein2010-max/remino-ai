# Demo script (about 5 minutes)

## Before you present
- Rehearse twice on the **installed APK** (not Expo Go).
- **10 minutes before:** open the app once to wake the cloud server (the free plan sleeps after 15 minutes).
- Profile -> **Load demo data**, so the budget, bills, streak and food list are filled.
- Keep sample pictures ready: a printed exam timetable, a milk packet, a shop or restaurant bill, a sample ID card
  (not a real Aadhaar).
- Add one reminder **3 minutes ahead** with **Remind me with alarm** on. It will ring during the demo.
- Phone volume up. Turn on "Show touches" in Developer options so judges can follow your taps.

## Opening line (15 seconds)
"Bills, exams, warranties, food expiry, money: life admin is scattered everywhere. Remino reads it from a photo,
asks you to approve it, and reminds you at the right time, on your phone and on WhatsApp."

## The demo
If time is short, do 1 -> 2 -> 3 -> 4 -> 5. The rest are quick extras.

1. **Scan a timetable** (Create -> Scan -> Document). The review screen shows a confidence level and "Please check" on
   an unclear date. Fix one, then Save. *Point: the AI proposes, you approve. It never guesses a date.*
2. **Home and Timeline.** The exams appear in date order. The Home card shows "You will get an alert today at ...".
3. **Alarm.** The reminder you set earlier rings at alarm volume, even on silent. Tap **Snooze 10 min** or **Stop**.
   Show Profile -> **Sounds** (Chime, Bell, alarm sounds) and tap ▶.
4. **Monthly Budget** (My Life -> Monthly Budget). The ring shows what is left, where the money went, and
   "Where to cut back" (over a limit, the month-end pace, up on last month, subscriptions). Tap **Scan a bill**,
   photograph the bill, check the amount, then Save. A "Close to your budget" alert appears straight away.
5. **Ask Remino:** "What am I forgetting?" Every line comes from your saved records, not from guesses.
6. **Milk label** (Create -> Scan -> Food label). It records "use-by" or "best-before" and never says food is safe.
7. **Warranty** (My Life -> Warranty & Returns -> Take a photo of an invoice). The warranty end date is worked out
   from the purchase date plus the warranty period.
8. **Document Vault** (My Life -> Document Vault). Take a photo of the front and back of the sample ID card and add an
   expiry date. *Point: the photos stay on the phone and are never uploaded.*
9. **Habits & Routines.** Show the streak (flame), this week's dots, and the "Did you finish?" check-in. Tap Yes and
   the streak goes up.
10. **Family Circle.** Share "Pay rent" and a grocery list. In Grocery, use **Select all -> Move all to In stock**.
11. **Duplicate guard.** Scan the same timetable again: "Looks like a duplicate", left unticked.

## Closing line (10 seconds)
"Remino uses AI only to read messy input. Everything else is clear rules you can check, and you approve every item.
It runs in the cloud, works offline for alerts, and keeps your ID documents on your phone."

## If a judge asks
- **Tech:** React Native (Expo), FastAPI on Render, Firebase Firestore, Gemini to read images, Tesseract as the offline
  backup, local notifications, WhatsApp Cloud API.
- **WhatsApp:** built and tested in demo mode; Meta is reviewing the business account before real messages are allowed.
- **Android only:** Remino is built and tested for Android phones.
- **Not built yet:** Tamil language, sign-in for everyone (it uses demo sign-in now), bank SMS import.

## New in v0.19 (show these if there is time)

1. **Speak to Remino:** Create → Speak. Tap the big microphone, say "Pay electricity bill on Friday at 6 pm", tap stop. Remino writes it down and opens the review screen.
2. **Notification bell:** the bell on Home shows every alert from the last 7 days. The red number counts the ones you have not opened yet.
3. **Family chat:** Family → chat bubble icon (next to the calendar). Everyone in the circle is in it automatically. Send a message, a photo, a 30-second video and a voice note.
4. **Mark as not done:** long-press a finished item in the Timeline. A clear menu now explains each choice.
5. **Sounds:** Profile → Sounds. Ten reminder tones and nine alarm sounds; alarms ring for 25 seconds.
