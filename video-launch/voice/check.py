"""check.py DIR : hear each take back with Whisper (match %), and measure pitch movement (flat = robotic)."""
import sys, json, re, difflib, glob, os
import numpy as np, librosa
from faster_whisper import WhisperModel
here = os.path.dirname(os.path.abspath(__file__)); T = json.load(open(here + '/lines.json', encoding='utf-8'))
n = lambda s: re.sub(r"[^a-z0-9 ]", " ", s.lower().replace("'", "")).split()
m = WhisperModel('small', device='cpu', compute_type='int8', cpu_threads=6); out = {}
for d in sys.argv[1:]:
    for f in sorted(glob.glob(d + '/*.wav')):
        k = os.path.basename(f)[:-4]; key = k.rsplit('_', 1)[0]
        seg, _ = m.transcribe(f, language='en', word_timestamps=True, beam_size=5)
        w = [(x.word.strip(), round(x.start, 2), round(x.end, 2)) for s in seg for x in s.words]; t = ' '.join(x[0] for x in w)
        r = difflib.SequenceMatcher(None, n(T[key]), n(t)).ratio()
        y, sr = librosa.load(f, sr=16000); f0, v, _ = librosa.pyin(y, fmin=65, fmax=400, sr=sr); f0 = f0[v]
        st = np.std(12 * np.log2(f0 / np.median(f0))) if len(f0) > 10 else 0  # pitch movement in semitones
        out[k] = w
        print(f"{d.split('/')[-1]:13} {k:6} match {r*100:3.0f}%  pitch-move {st:4.2f} st  {len(y)/sr:4.1f}s | {t}", flush=True)
        json.dump(out, open(d + '/words.json', 'w', encoding='utf-8'))
