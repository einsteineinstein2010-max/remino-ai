# Sending Remino reminders on WhatsApp

Remino uses Meta's official **WhatsApp Cloud API**. Until you set it up, the app runs in
**demo mode**: nothing is sent, the 6-digit code is shown in the app, and every message
Remino would send appears in Profile → WhatsApp reminders (tap your photo at the top of Home
to open Profile). That is enough for a demo.

## 1. Create the WhatsApp app (about 15 minutes)

1. Go to https://developers.facebook.com, sign in, then **My Apps → Create app**.
   Choose the **Business** type and give it a name like "Remino".
2. On the app page, add the **WhatsApp** product and click **Set up**.
3. Open **WhatsApp → API Setup**. Meta gives you:
   - a free **test phone number** that sends the messages,
   - its **Phone number ID** (copy it),
   - a **temporary access token** (lasts 24 hours, copy it).
4. Under **To**, add the WhatsApp numbers that should receive messages (up to 5 with the
   test number). Each one gets a code on WhatsApp to confirm.

## 2. Create the two message templates

WhatsApp only lets businesses start a chat with an approved template.
In **WhatsApp Manager → Message templates → Create template**:

| Name | Category | Language | Content |
|---|---|---|---|
| `remino_otp` | Authentication | English | Code delivery: **Copy code** button (Meta writes the text: "{{1}} is your verification code.") |
| `remino_reminder` | Utility | English | Body: `Remino reminder: {{1}}` (sample: `Netflix renews tomorrow at 10:00 am`) |

Approval is usually quick. If you pick "English (US)" instead of "English", set
`WHATSAPP_LANG=en_US` below.

## 3. Add the keys to `backend/.env`

```
WHATSAPP_TOKEN=paste-the-access-token
WHATSAPP_PHONE_ID=paste-the-phone-number-id
```

Restart the server. Profile → Server shows the AI reader; the server's `/health` page now
says `"whatsapp": "connected"`. In the app, Profile → WhatsApp reminders → **Send a test
message** checks that everything works.

The temporary token stops after 24 hours. For a token that lasts, create a **System user**
in Meta Business settings and give it the `whatsapp_business_messaging` permission.

## How sending works

- Every minute the server checks for alerts that are due, the same ones the phone shows:
  for example 1 day before a subscription renews, a bill is due, or a free trial ends.
  Routines are sent at their start time on their days.
- Each alert is sent once. Alerts older than 90 minutes are skipped, so switching the
  laptop on in the morning does not send a pile of old messages.
- **The server must be running** for WhatsApp messages to go out. Phone notifications work
  without it.
- Family tasks given to someone go only to that person.
- Meta charges a small fee per template message in India after the free allowance; check
  the current WhatsApp pricing page before going live.
