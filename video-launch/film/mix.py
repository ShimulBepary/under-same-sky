# uv run --with numpy --with scipy --with soundfile --with librosa python mix.py
# The film's sound: a sad high piano while they are apart (muffled during the split), warm piano chords from the hug on,
# soft rain under both rain shots, effects only on things you see happen. Ends at -15 LUFS, peak under -1 dB.
import subprocess
import numpy as np, librosa, soundfile as sf
from scipy.signal import butter, sosfiltfilt

SR, END = 48000, 90.0
SPLIT, CODE, HUG, END_CARD = 10.5, 27.0, 36.0, 85.0
RAIN = [(7.0, 10.5), (64.0, 72.0)]
n = int(SR * END)
t = np.arange(n) / SR

def load(f):
    y = librosa.load(f, sr=SR, mono=False)[0]
    return np.vstack([y, y]) if y.ndim == 1 else y

def ramp(a, b):  # 0 before a, 1 after b, smooth in between
    return np.clip((t - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((t - a) / (b - a), 0, 1))

def bed(f, at, offset, gain):
    y = load(f)[:, int(offset * SR):]
    out = np.zeros((2, n)); i = int(at * SR); m = min(y.shape[1], n - i)
    out[:, i:i + m] = y[:, :m] * gain
    return out

def rms_db(y):
    return 20 * np.log10(np.sqrt(np.mean(y[:, np.abs(y).max(0) > 1e-4] ** 2)) + 1e-9)

# act one: "Touching Moments Two - Higher" (very quiet master, so it is levelled to the second track)
sad = bed('assets/music/Touching_Moments_Two_-_Higher.mp3', 0, 0, 1.0)
warm = bed('assets/music/Dreamer.mp3', HUG - 1.5, 0, 1.0)
sad *= 10 ** ((rms_db(warm) - 4 - rms_db(sad)) / 20)  # sits a little under the warm theme
low = sosfiltfilt(butter(4, 700, 'low', fs=SR, output='sos'), sad)
k = ramp(SPLIT, SPLIT + 1.5) * (1 - ramp(CODE, CODE + 1))  # muffled while they are in two frames
sad = sad * (1 - k) + low * k * 1.3
sad *= (1 - ramp(HUG - 1.5, HUG + 0.5))
warm *= ramp(HUG - 1.5, HUG + 0.3) * (1 - ramp(END - 3.5, END - 0.2))
out = sad + warm

# rain: pink-ish noise, band-passed, slow swell
rng = np.random.default_rng(7)
noise = sosfiltfilt(butter(2, [400, 6000], 'band', fs=SR, output='sos'), rng.standard_normal((2, n)))
rain_env = sum(ramp(a - 0.6, a + 0.6) * (1 - ramp(b - 0.8, b + 0.2)) for a, b in RAIN)
out += noise * rain_env * 0.035

def fx(name, at, g):
    s = load(f'assets/sfx/{name}.mp3') * g; i = int(at * SR); m = min(s.shape[1], n - i)
    out[:, i:i + m] += s[:, :m]

fx('whoosh-short', SPLIT - 0.15, 0.25)   # the screen splits in two
fx('pop', CODE + 0.4, 0.25)              # the room code appears
fx('chime', HUG + 0.25, 0.35)            # the hug
fx('sparkle', 47.2, 0.3)                 # the flower is given
fx('pop', 58.7, 0.2)                     # the Sky guide card
fx('chime', END_CARD + 0.6, 0.3)         # the name

sf.write('assets/mix-story-raw.wav', (out / np.abs(out).max() * 0.8).T, SR)
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', 'assets/mix-story-raw.wav', '-af',
                'loudnorm=I=-15:TP=-1.5:LRA=11', '-ar', '48000', 'assets/mix-story.wav'], check=True)
print('ok')
