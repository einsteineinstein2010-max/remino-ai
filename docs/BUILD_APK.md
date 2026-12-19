# Custom sounds: build the installed app (APK)

Expo Go can only play the phone's default notification sound. Remino's own sounds
(Chime, Bell, Soft pop, Marimba, and the alarm sounds) play in an app you install
from an APK. Everything else, including "Remind me with alarm", already works in Expo Go:
there the alarm rings at alarm volume with the phone's default sound.

## 1. Add the sounds to `mobile/app.json`

Replace the plain `"expo-notifications"` entry in `"plugins"` with this (keep your other plugins):

```json
["expo-notifications", {
  "sounds": [
    "./assets/sounds/remino_chime.wav",
    "./assets/sounds/remino_bell.wav",
    "./assets/sounds/remino_pop.wav",
    "./assets/sounds/remino_marimba.wav",
    "./assets/sounds/remino_alarm_beep.wav",
    "./assets/sounds/remino_alarm_rise.wav",
    "./assets/sounds/remino_alarm_digital.wav"
  ]
}]
```

and add `"SCHEDULE_EXACT_ALARM"` and `"VIBRATE"` to `"android" > "permissions"`.

The app talks to your laptop over plain `http://`, which installed Android apps block unless allowed:

```
cd mobile
npx expo install expo-build-properties
```

then add this to `"plugins"` too:

```json
["expo-build-properties", { "android": { "usesCleartextTraffic": true } }]
```

## 2. Build the APK (free Expo account)

```
npm install -g eas-cli
eas login
cd mobile
eas build -p android --profile preview
```

`eas.json` (in `mobile/`) has the `preview` profile, which makes an `.apk`. The build runs on
Expo's servers and takes about 10-20 minutes. Open the link it prints on your phone, download the
APK and install it (allow "Install unknown apps" for your browser when asked).

The server address is built into the APK from `src/config.js`, so set it to your laptop's
Wi-Fi address (for example `http://192.168.1.5:8000`) before building, and keep the phone on the
same Wi-Fi.

## 3. Pick the sounds

Profile > Sounds > Reminder sound / Alarm sound. Tap the play button to hear each one.
Android keeps one channel per sound, so you can also change volume or vibration for each in
the phone's Settings > Apps > Remino AI > Notifications.

The sound files are original tones made for Remino (`assets/sounds/`), free to use.
