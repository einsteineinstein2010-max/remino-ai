"""Makes Remino's notification and alarm sounds (original tones from sine waves, free to use).

    python tools/make_sounds.py mobile/assets/sounds

Reminder sounds are short (under 2 s). Alarm sounds are about 25 s so they keep ringing
until you look at the phone (Android plays the whole file).
"""
import sys
import wave

import numpy as np

SR = 22050
OUT = sys.argv[1] if len(sys.argv) > 1 else "."


def t(sec):
    return np.arange(int(SR * sec)) / SR


def note(freq, dur, decay=4.0, partials=((1, 1.0),), attack=0.006):
    x = t(dur)
    y = sum(a * np.sin(2 * np.pi * freq * m * x) for m, a in partials)
    return y * np.exp(-decay * x) * np.minimum(1, x / attack)


def place(buf, sig, at):
    i = int(at * SR)
    if i < len(buf):
        buf[i:i + len(sig)] += sig[: len(buf) - i]


def save(name, y, peak=0.85):
    y = y / (np.max(np.abs(y)) or 1) * peak
    fade = int(0.02 * SR)
    y[-fade:] *= np.linspace(1, 0, fade)
    with wave.open(f"{OUT}/{name}.wav", "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((y * 32767).astype("<i2").tobytes())


def beep(freq, dur):
    x = t(dur)
    y = np.sign(np.sin(2 * np.pi * freq * x)) * 0.35 + np.sin(2 * np.pi * freq * x) * 0.65
    return y * np.minimum(1, x / 0.005) * np.minimum(1, (dur - x) / 0.005)


BELL = ((1, 1.0), (2.0, 0.35), (3.01, 0.18), (4.2, 0.08))
HAND = ((1, 1.0), (2.76, 0.5), (5.40, 0.25), (8.93, 0.1))
WOOD = ((1, 1.0), (3.9, 0.25), (9.2, 0.05))
PLUCK = ((1, 1.0), (2, 0.5), (3, 0.25), (4, 0.12), (5, 0.06))
C5, D5, E5, F5, G5, A5, B5, C6, E6, G6 = 523.3, 587.3, 659.3, 698.5, 784.0, 880.0, 987.8, 1046.5, 1318.5, 1568.0

# ------------------------------------------------------------------ reminder sounds (short)
y = np.zeros(int(SR * 1.6)); place(y, note(E6, 1.2, 3.5, BELL), 0); place(y, note(B5, 1.3, 3.0, BELL), 0.18)
save("remino_chime", y)
save("remino_bell", note(A5, 2.0, 2.2, HAND))
x = t(0.35); f = 380 + 900 * x / 0.35
save("remino_pop", np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-12 * x) * np.minimum(1, x / 0.004), 0.75)
y = np.zeros(int(SR * 1.2))
for i, fr in enumerate((C5, E5, G5)):
    place(y, note(fr, 0.6, 7.0, WOOD), i * 0.13)
save("remino_marimba", y)
# new in v0.19
y = np.zeros(int(SR * 1.8)); place(y, note(G5, 1.4, 2.6, BELL), 0); place(y, note(E5, 1.5, 2.4, BELL), 0.42)
save("remino_dingdong", y)
x = t(0.5); f = 1400 - 700 * x / 0.5
save("remino_droplet", np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-9 * x) * np.minimum(1, x / 0.003), 0.75)
y = np.zeros(int(SR * 1.6))
for i, fr in enumerate((C5, E5, G5, C6, E6)):
    place(y, note(fr, 1.0, 3.5, PLUCK), i * 0.07)
save("remino_harp", y)
save("remino_ping", note(G6, 1.0, 5.0, ((1, 1.0), (2.01, 0.2))), 0.7)
y = np.zeros(int(SR * 1.5))
for i, fr in enumerate((E6, G6, E6 * 1.5, G6 * 1.25)):
    place(y, note(fr, 0.5, 6.0, BELL) * (1 - i * 0.12), i * 0.11)
save("remino_twinkle", y, 0.7)

# ------------------------------------------------------------------ alarm sounds (about 25 s)
ALARM = 25.0
y = np.zeros(int(SR * ALARM))  # classic beep: four beeps, a pause, again
for g in range(int(ALARM / 1.3)):
    for k in range(4):
        place(y, beep(2048 / 2.3, 0.09), g * 1.3 + k * 0.16)
save("remino_alarm_beep", y, 0.9)

y = np.zeros(int(SR * ALARM))  # rising: a three-note phrase that gets louder
n = int(ALARM / 1.25)
for g in range(n):
    for k, fr in enumerate((G5, B5, D5 * 2)):
        place(y, note(fr, 0.45, 3.0, BELL) * (0.3 + 0.7 * min(1, g / 8)), g * 1.25 + k * 0.16)
save("remino_alarm_rise", y, 0.9)

y = np.zeros(int(SR * ALARM))  # digital clock: two alternating tones
for k in range(int(ALARM / 0.3)):
    if (k // 8) % 2 == 0:  # 8 beeps, then a short rest
        place(y, beep(1000 if k % 2 == 0 else 1320, 0.12), k * 0.3)
save("remino_alarm_digital", y, 0.85)

y = np.zeros(int(SR * ALARM))  # morning: a gentle tune that slowly gets louder
tune = (C5, E5, G5, C6, G5, E5, D5, F5, A5, D5 * 2, A5, F5)
for g in range(int(ALARM / 3.0)):
    for k, fr in enumerate(tune):
        place(y, note(fr, 0.7, 3.2, PLUCK) * (0.25 + 0.75 * min(1, g / 5)), g * 3.0 + k * 0.24)
save("remino_alarm_morning", y, 0.9)

y = np.zeros(int(SR * ALARM))  # church bells
for g in range(int(ALARM / 2.4)):
    for k, fr in enumerate((G5, E5, C5, G5 / 2 * 1.5)):
        place(y, note(fr, 2.2, 1.6, HAND) * 0.8, g * 2.4 + k * 0.55)
save("remino_alarm_bells", y, 0.9)

x = t(ALARM)  # siren: a soft up-and-down sweep
f = 700 + 350 * np.sin(2 * np.pi * x / 1.6)
y = np.sin(2 * np.pi * np.cumsum(f) / SR) * 0.8 + 0.2 * np.sin(2 * np.pi * 2 * np.cumsum(f) / SR)
save("remino_alarm_siren", y * np.minimum(1, x / 0.3), 0.8)

y = np.zeros(int(SR * ALARM))  # retro: an 8-bit game tune
melody = (E5, E5, 0, E5, 0, C5, E5, 0, G5, 0, 0, 0, G5 / 2, 0, 0, 0)
for g in range(int(ALARM / 2.4)):
    for k, fr in enumerate(melody):
        if fr:
            place(y, beep(fr, 0.12) * 0.8, g * 2.4 + k * 0.15)
save("remino_alarm_retro", y, 0.85)

y = np.zeros(int(SR * ALARM))  # pulse: deep, fast double knocks
for k in range(int(ALARM / 0.7)):
    place(y, note(440, 0.18, 14, WOOD), k * 0.7)
    place(y, note(440, 0.18, 14, WOOD), k * 0.7 + 0.16)
save("remino_alarm_pulse", y, 0.9)
print("ok")
