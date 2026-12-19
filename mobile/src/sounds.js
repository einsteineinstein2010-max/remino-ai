// Notification sounds. The files are in assets/sounds and are added to the app by the
// expo-notifications plugin (app.json). Android sets the sound per channel, and a channel's
// sound cannot change after it is made, so every sound gets its own channel.
//
// Expo Go cannot play an app's own sound files: there the phone's default sound plays.
// The installed app (an APK built with EAS, see docs/BUILD_APK.md) plays the chosen sound.
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { currentPrefs } from './prefs';

// [key, label, file]
export const TONES = [
  ['default', "Phone's default", null],
  ['chime', 'Chime', 'remino_chime.wav'],
  ['bell', 'Bell', 'remino_bell.wav'],
  ['dingdong', 'Ding dong', 'remino_dingdong.wav'],
  ['harp', 'Harp', 'remino_harp.wav'],
  ['twinkle', 'Twinkle', 'remino_twinkle.wav'],
  ['marimba', 'Marimba', 'remino_marimba.wav'],
  ['droplet', 'Droplet', 'remino_droplet.wav'],
  ['ping', 'Ping', 'remino_ping.wav'],
  ['pop', 'Soft pop', 'remino_pop.wav'],
];
// Alarm sounds play for about 25 seconds, and the alarm rings again every minute until Stop.
export const ALARM_TONES = [
  ['default', "Phone's default", null],
  ['beep', 'Classic beep', 'remino_alarm_beep.wav'],
  ['digital', 'Digital clock', 'remino_alarm_digital.wav'],
  ['rise', 'Rising', 'remino_alarm_rise.wav'],
  ['morning', 'Gentle morning', 'remino_alarm_morning.wav'],
  ['bells', 'Bells', 'remino_alarm_bells.wav'],
  ['siren', 'Siren', 'remino_alarm_siren.wav'],
  ['retro', 'Retro game', 'remino_alarm_retro.wav'],
  ['pulse', 'Pulse', 'remino_alarm_pulse.wav'],
];

/** True inside Expo Go, where only the phone's default sound can play. */
export function inExpoGo() {
  try {
    return Constants.executionEnvironment === 'storeClient' || Constants.appOwnership === 'expo';
  } catch {
    return false;
  }
}

const find = (list, key) => list.find((x) => x[0] === key) || list[0];
const usable = (list, key) => (inExpoGo() ? list[0] : find(list, key));

export const toneLabel = (key) => find(TONES, key)[1];
export const alarmToneLabel = (key) => find(ALARM_TONES, key)[1];

/** { channelId, sound } for ordinary reminders, using the saved choice (or one to try). */
export function reminderSound(key = currentPrefs().tone) {
  const [k, , file] = usable(TONES, key);
  return { channelId: k === 'default' ? 'reminders' : `reminders-${k}`, sound: file || 'default' };
}

/** { channelId, sound } for alarms: alarm volume, past Do Not Disturb, long vibration. */
export function alarmSound(key = currentPrefs().alarmTone) {
  const [k, , file] = usable(ALARM_TONES, key);
  return { channelId: `alarm-${k}`, sound: file || 'default' };
}

const made = new Set();

/** Makes the Android channels for the chosen sounds (and the one being tried). Safe to call often. */
export async function ensureChannels(tone = currentPrefs().tone, alarmTone = currentPrefs().alarmTone) {
  if (Platform.OS !== 'android') return;
  const N = Notifications;
  const jobs = [];
  const r = reminderSound(tone);
  if (!made.has(r.channelId)) {
    jobs.push([r.channelId, {
      name: r.channelId === 'reminders' ? 'Reminders' : `Reminders (${toneLabel(tone)})`,
      importance: N.AndroidImportance.HIGH,
      sound: r.sound,
    }]);
  }
  const a = alarmSound(alarmTone);
  if (!made.has(a.channelId)) {
    jobs.push([a.channelId, {
      name: `Alarms (${alarmTone === 'default' || inExpoGo() ? "phone's sound" : alarmToneLabel(alarmTone)})`,
      description: 'Reminders you asked to ring like an alarm',
      importance: N.AndroidImportance.MAX,
      sound: a.sound,
      vibrationPattern: [0, 900, 400, 900, 400, 900],
      bypassDnd: true,
      lockscreenVisibility: N.AndroidNotificationVisibility ? N.AndroidNotificationVisibility.PUBLIC : undefined,
      audioAttributes: N.AndroidAudioUsage ? {
        usage: N.AndroidAudioUsage.ALARM,
        contentType: N.AndroidAudioContentType ? N.AndroidAudioContentType.SONIFICATION : undefined,
      } : undefined,
    }]);
  }
  for (const [id, cfg] of jobs) {
    try {
      await N.setNotificationChannelAsync(id, cfg);
      made.add(id);
    } catch {
      // A channel that cannot be made falls back to the default one.
    }
  }
}

/** Plays a sound now as a notification, so it is heard exactly as a reminder would be. */
export async function previewSound(kind, key) {
  if (kind === 'alarm') await ensureChannels(currentPrefs().tone, key); else await ensureChannels(key, currentPrefs().alarmTone);
  const snd = kind === 'alarm' ? alarmSound(key) : reminderSound(key);
  const label = kind === 'alarm' ? alarmToneLabel(key) : toneLabel(key);
  await Notifications.scheduleNotificationAsync({
    content: {
      title: kind === 'alarm' ? `Alarm sound: ${label}` : `Reminder sound: ${label}`,
      body: inExpoGo() ? "Expo Go plays your phone's default sound. The installed app plays this one." : 'This is how it will sound.',
      sound: snd.sound,
      data: { kind: 'preview' },
    },
    trigger: Platform.OS === 'android' ? { channelId: snd.channelId } : null,
  });
}
