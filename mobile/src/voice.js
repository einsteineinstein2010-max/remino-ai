// Recording voice: "Speak to Remino" and voice notes in the family chat.
// AAC at 16 kHz mono: small files (about 8 KB a second) that Gemini and the phone both play.
import { useEffect, useRef, useState } from 'react';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';

export const VOICE_PRESET = {
  ...RecordingPresets.HIGH_QUALITY,
  extension: '.aac',
  sampleRate: 16000,
  numberOfChannels: 1,
  bitRate: 64000,
  android: { ...(RecordingPresets.HIGH_QUALITY.android || {}), extension: '.aac', outputFormat: 'aac_adts', audioEncoder: 'aac', sampleRate: 16000 },
};

/**
 * const v = useVoice({ maxSeconds: 60 });
 * await v.start() -> true when recording; const uri = await v.stop() -> file, or null.
 * v.recording, v.seconds.
 */
export function useVoice({ maxSeconds = 60 } = {}) {
  const recorder = useAudioRecorder(VOICE_PRESET);
  const state = useAudioRecorderState(recorder, 250);
  const [error, setError] = useState(null);
  const stopping = useRef(false);
  const seconds = Math.floor((state.durationMillis || 0) / 1000);

  const start = async () => {
    setError(null);
    const perm = await AudioModule.requestRecordingPermissionsAsync();
    if (!perm.granted) {
      setError('Allow the microphone for Remino in your phone settings.');
      return false;
    }
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    await recorder.prepareToRecordAsync();
    recorder.record();
    stopping.current = false;
    return true;
  };

  const stop = async () => {
    if (stopping.current) return null;
    stopping.current = true;
    try {
      await recorder.stop();
    } catch {
      return null;
    } finally {
      try { await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }); } catch {}
    }
    return recorder.uri || null;
  };

  const cancel = async () => { try { await recorder.stop(); } catch {} stopping.current = true; };

  // Stop by itself at the limit.
  const onLimit = useRef(null);
  useEffect(() => {
    if (state.isRecording && seconds >= maxSeconds && onLimit.current) onLimit.current();
  }, [seconds, state.isRecording, maxSeconds]);

  return { start, stop, cancel, recording: !!state.isRecording, seconds, error, onLimit };
}

export const clock = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
