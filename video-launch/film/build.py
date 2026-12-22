# uv run --with numpy --with scipy --with soundfile --with librosa python build.py
# The how-to-play film: lays every shot out around its voice line (real lengths), writes index.html and the sound mix.
import json, subprocess
import numpy as np, librosa, soundfile as sf
from scipy.signal import butter, sosfiltfilt

SR, END = 48000, 90.0
LINES = json.load(open('../voice/lines.json', encoding='utf-8'))

# segment: (voice line, feature label, [(clip, media start, seconds)]); the last part of each stretches to fit the line
SEGS = [
    ('l01', None, [('SPLIT', 0, 4.6)]),
    ('l02', 'Make your character', [('how_maker', 0.4, 2.2)]),
    ('l03', 'Room code', [('lobby_zoom', 0, 3.2)]),
    ('l04', 'Hug · Kiss', [('approach_hug', 4.0, 3.6), ('how_kiss_dance', 1.0, 2.6)]),
    ('l05', 'Hold hands · Dance', [('hold_walk', 0.3, 2.6), ('how_kiss_dance', 4.4, 2.4)]),
    ('l06', 'Chat', [('how_chat', 0.6, 2.8)]),
    ('l07', 'Imagine', [('how_imagine', 0.2, 5.0)]),
    ('l08', 'Hide and seek', [('how_hide', 0.4, 5.0), ('how_hide_found', 1.0, 3.6)]),
    ('l09', 'Us as animals', [('how_animals', 2.4, 3.2)]),
    ('l10', 'Swings', [('how_swing', 1.2, 4.6)]),
    ('l11', 'Slide', [('how_slide', 2.0, 3.4)]),
    ('l12', 'Fishing', [('fishing', 1.0, 4.0)]),
    ('l13', 'Give a flower', [('flower', 2.6, 3.6)]),
    ('l14', None, [('guide_bench', 1.5, 4.0)]),
    ('l15', 'Real weather', [('rain_together', 0.5, 4.6)]),
    ('l16', 'Stargazing', [('lie_stars', 0.5, 5.2)]),
    ('l17', 'Postcard', [('postcard_zoom', 4.0, 3.0)]),
    ('l18', None, [('END', 0, 4.0)]),
]
LEAD, TAIL = 0.35, 0.75  # silence before and after each line inside its segment
dur = lambda f: float(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]))

# voice: trim silence, keep the clean take
TAKE = json.load(open('../voice/takes.json')) if __import__('os').path.exists('../voice/takes.json') else {}  # line -> chosen retake file
CUT_AT_PAUSE = {'l01', 'l10', 'l11'}  # the model added a stray word after a long pause: keep only what comes before it
voice = {}
for k in LINES:
    y, _ = librosa.load(TAKE.get(k, f'../voice/lines/{k}_1.wav'), sr=SR)
    if k in CUT_AT_PAUSE:
        iv = librosa.effects.split(y, top_db=35)
        gaps = [iv[j][0] - iv[j - 1][1] for j in range(1, len(iv))]
        j = int(np.argmax(gaps)) + 1 if gaps else len(iv)
        if gaps and gaps[j - 1] > 0.5 * SR: y = y[: iv[j - 1][1]]  # cut at the longest pause, if it is a real break
        print(f'  {k}: cut at {len(y) / SR:.2f} s')
    if k == 'l10': y = y[: int(2.42 * SR)] * np.clip((2.42 - np.arange(int(2.42 * SR)) / SR) / 0.06, 0, 1)  # drop the stray "Yeah" after "pushes"
    y, _ = librosa.effects.trim(y, top_db=35)
    voice[k] = y

# layout: each segment lasts as long as its shots or its line, whichever is longer
plan, t = [], 0.0
for k, label, parts in SEGS:
    need = LEAD + len(voice[k]) / SR + TAIL
    have = sum(p[2] for p in parts)
    if need > have: parts = parts[:-1] + [(parts[-1][0], parts[-1][1], parts[-1][2] + need - have)]
    plan.append((k, label, parts, t)); t += sum(p[2] for p in parts)
END_CARD = 5.5
spare = END - (t - plan[-1][2][0][2]) - END_CARD
assert spare >= 0, f'film runs {t:.1f} s, over 90'
mid = len(plan) - 2  # every shot but the opening and the end card gets an equal share of the spare time
t = 0.0
for i, (k, label, parts, _) in enumerate(plan):
    if 0 < i < len(plan) - 1: parts = parts[:-1] + [(parts[-1][0], parts[-1][1], parts[-1][2] + spare / mid)]
    if i == len(plan) - 1: parts = [(parts[0][0], 0, END_CARD)]
    plan[i] = (k, label, parts, t); t += sum(p[2] for p in parts)
assert abs(t - END) < 0.01, t
for k, label, parts, s in plan:
    for c, ms, d in parts:
        if c not in ('SPLIT', 'END') and ms + d > dur(f'assets/clips/{c}.mp4') + 0.05:
            print(f'  note: {c} holds its last frame for {ms + d - dur(f"assets/clips/{c}.mp4"):.1f} s')

# ---------- index.html ----------
H = []
vid = lambda i, src, s, d, ms, extra='': H.append(f'  <video id="v{i}" class="clip"{extra} src="assets/clips/{src}.mp4" data-start="{s:.2f}" data-duration="{d:.2f}" data-media-start="{ms}" data-track-index="0" muted playsinline></video>')
caps, labels, i = [], [], 0
for k, label, parts, s in plan:
    t0 = s
    for c, ms, d in parts:
        i += 1
        if c == 'SPLIT':
            H.append(f'  <div id="hl" class="half"><video id="v{i}a" class="clip" data-layout-allow-overflow src="assets/clips/you_morning.mp4" data-start="0" data-duration="{d:.2f}" data-media-start="0.3" data-track-index="2" muted playsinline></video></div>')
            H.append(f'  <div id="hr" class="half"><video id="v{i}b" class="clip" data-layout-allow-overflow src="assets/clips/them_park.mp4" data-start="0" data-duration="{d:.2f}" data-media-start="0.3" data-track-index="4" muted playsinline></video></div>')
            H.append(f'  <div id="tagL" class="tag clip" data-start="0" data-duration="{d:.2f}" data-track-index="5">You</div>')
            H.append(f'  <div id="tagR" class="tag clip" data-start="0" data-duration="{d:.2f}" data-track-index="6">Them, far away</div>')
            H.append(f'  <div id="divider" class="clip" data-start="0" data-duration="{d:.2f}" data-track-index="7"></div>')
        elif c == 'END':
            H.append(f'  <div id="end" class="clip" data-start="{t0:.2f}" data-duration="{d:.2f}" data-track-index="10"><p class="mark">Under Same Sky</p><p class="url">undersamesky.dev</p><p class="small">Runs in your browser. No sign-up.</p></div>')
        else:
            vid(i, c, t0, d, ms)
        t0 += d
    v0 = s + LEAD
    caps.append(f'  <p id="c{k}" class="cap clip" data-start="{v0:.2f}" data-duration="{len(voice[k]) / SR + 0.45:.2f}" data-track-index="9">{LINES[k]}</p>')
    if label: labels.append(f'  <div id="t{k}" class="label clip" data-start="{s:.2f}" data-duration="{t0 - s:.2f}" data-track-index="8">{label}</div>')
end_at = plan[-1][3]

tpl = open('tpl/index.template.html', encoding='utf-8').read()
html = tpl.replace('<!--CLIPS-->', '\n'.join(H)).replace('<!--LABELS-->', '\n'.join(labels)).replace('<!--CAPS-->', '\n'.join(caps)).replace('END_AT', f'{end_at:.2f}')
open('index.html', 'w', encoding='utf-8').write(html)

# ---------- sound ----------
n = int(SR * END); tt = np.arange(n) / SR
def load(f):
    y = librosa.load(f, sr=SR, mono=False)[0]
    return np.vstack([y, y]) if y.ndim == 1 else y
vo = np.zeros(n)
hp = butter(2, 90, 'high', fs=SR, output='sos')
for k, label, parts, s in plan:
    y = sosfiltfilt(hp, voice[k]); y /= np.sqrt(np.mean(y ** 2)) + 1e-9  # every line at the same loudness
    a = int((s + LEAD) * SR); vo[a:a + len(y)] += y[: n - a]
music = load('assets/music/Dreamer.mp3')[:, :n]
music = np.pad(music, ((0, 0), (0, n - music.shape[1])))
music *= np.minimum(1, tt / 1.5) * np.clip((END - tt) / 3, 0, 1)  # fade in, fade out
from scipy.ndimage import uniform_filter1d  # running mean, fast on 4 million samples
env = uniform_filter1d((np.abs(vo) > 0.05).astype(float), int(0.25 * SR))
env = uniform_filter1d(np.clip(env * 4, 0, 1), int(0.3 * SR))  # smooth duck
m_rms = np.sqrt(np.mean(music ** 2)); music *= 0.12 / m_rms * (1 - 0.6 * env)  # music sits about 8 dB under the voice
out = music + np.vstack([vo, vo]) * 0.25
def fx(name, at, g):
    y = load(f'assets/sfx/{name}.mp3') * g; i = int(at * SR); m = min(y.shape[1], n - i); out[:, i:i + m] += y[:, :m]
st = {k: s for k, _, _, s in plan}
fx('pop', st['l03'] + 0.3, 0.2)       # the room code card
fx('chime', st['l04'] + 3.0, 0.25)    # the hug
fx('sparkle', st['l07'] + 3.4, 0.25)  # the wish appears
fx('sparkle', st['l13'] + 2.0, 0.22)  # the flower is given
fx('chime', end_at + 0.5, 0.25)       # the name
sf.write('assets/mix-raw.wav', (out / np.abs(out).max() * 0.8).T, SR)
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', 'assets/mix-raw.wav', '-af', 'loudnorm=I=-15:TP=-1.5:LRA=11', '-ar', '48000', 'assets/mix.wav'], check=True)
for k, label, parts, s in plan: print(f'{s:5.1f}s {k} {label or ""} ({len(voice[k]) / SR:.1f}s voice)')
print(f'end card {end_at:.1f}-90 s')
