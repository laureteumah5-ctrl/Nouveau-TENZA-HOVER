"""TENZA NEW YEAR 2027 — the three sound files.
TENZA_POWER_ON.wav       startup sound (synthesised): a soft electronic beep, an electric charge-up, a final click and thump.
TENZA_STARTUP_MUSIC.wav  9 s of the ElevenLabs track 'Tenza New Year Edition 2027' cut to the animation: the quiet intro
                         (standby), the bass entering at 3 s (energy), the full drop from ~4 s (TENZA), faded out at the end.
TENZA_RIDING_MUSIC.wav   the whole track made seamless for looping while riding (its end cross-faded into its start).
"""
import sys, wave, numpy as np
SR = 48000
src, out = sys.argv[1], sys.argv[2]

def read(path):
    w = wave.open(path); a = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
    return a.reshape(-1, w.getnchannels())
def write(path, a):
    a = np.clip(a, -1, 1)
    w = wave.open(path, 'wb'); w.setnchannels(a.shape[1]); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((a * 32767).astype(np.int16).tobytes()); w.close()
def env(n, a, r):
    e = np.ones(n); ka, kr = int(a * SR), int(r * SR)
    if ka: e[:ka] = np.linspace(0, 1, ka) ** 2
    if kr: e[-kr:] *= np.linspace(1, 0, kr) ** 2
    return e
t_ = lambda d: np.arange(int(d * SR)) / SR

song = read(src)

# --- Startup music: 13.0 s → 22.0 s of the track -------------------------------------------------
a = song[int(13.0 * SR):int(22.0 * SR)].copy()
a *= env(len(a), 1.0, 0.8)[:, None]
write(f'{out}/TENZA_STARTUP_MUSIC.wav', a * 0.95)

# --- Riding music: the whole track, its last 2 s cross-faded into its first 2 s ------------------
x = 2.0; k = int(x * SR)
body = song[:len(song) - k].copy()
tail = song[len(song) - k:]
fade = np.linspace(0, 1, k)[:, None]
body[:k] = body[:k] * fade + tail * (1 - fade)
write(f'{out}/TENZA_RIDING_MUSIC.wav', body * 0.95)

# --- Power-on sound (3.6 s) ----------------------------------------------------------------------
n = int(3.6 * SR); s = np.zeros(n)
def add(at, sig):
    i = int(at * SR); s[i:i + len(sig)] += sig[:max(0, n - i)]
rng = np.random.default_rng(2027)
# 1. the button: a short click and a two-tone beep
add(0.00, rng.standard_normal(int(0.006 * SR)) * np.linspace(1, 0, int(0.006 * SR)) * 0.5)
for f, at in ((1320, 0.02), (1980, 0.14)):
    tt = t_(0.11); add(at, np.sin(2 * np.pi * f * tt) * env(len(tt), 0.004, 0.06) * 0.32)
# 2. the electric charge-up (0.3 → 2.3 s): a rising tone with a buzzing edge and a crackle
tt = t_(2.0); f = 90 * (8 ** (tt / 2.0)); ph = 2 * np.pi * np.cumsum(f) / SR
tone = 0.5 * np.sin(ph) + 0.22 * np.sign(np.sin(ph * 2)) * (tt / 2.0) + 0.12 * np.sin(ph * 3.01)
crackle = rng.standard_normal(len(tt)) * (rng.random(len(tt)) < 0.004 + 0.02 * tt / 2.0) * 0.6
add(0.3, (tone * 0.35 + crackle * 0.25) * env(len(tt), 0.4, 0.05) * (0.3 + 0.7 * tt / 2.0))
# 3. online: a click, a deep thump and a bright shimmer
add(2.3, rng.standard_normal(int(0.01 * SR)) * np.linspace(1, 0, int(0.01 * SR)) * 0.7)
tt = t_(1.2); add(2.3, np.sin(2 * np.pi * (55 + 60 * np.exp(-tt * 18)) * tt) * np.exp(-tt * 4) * 0.9)
tt = t_(1.3); add(2.32, sum(np.sin(2 * np.pi * f * tt) for f in (2093, 2637, 3136)) / 3 * np.exp(-tt * 3) * 0.18)
s /= max(1e-6, np.abs(s).max()) / 0.9
write(f'{out}/TENZA_POWER_ON.wav', np.stack([s, s], 1))
print('ok')
