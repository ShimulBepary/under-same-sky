"""say.py REF|default OUTDIR [seed ...] [--only A,B] : read lines.json in English with Chatterbox Multilingual (MIT), on the CPU."""
import json, sys, time, torch, soundfile as sf
from pathlib import Path
here = Path(__file__).parent; a = sys.argv[1:]
only = a.pop(a.index("--only") + 1).split(",") if "--only" in a else None
if "--only" in a: a.remove("--only")
ref, out, seeds = a[0], Path(a[1]), [int(s) for s in a[2:]] or [1]
out.mkdir(parents=True, exist_ok=True); torch.set_num_threads(8)
_load = torch.load; torch.load = lambda *a, **k: _load(*a, **{**k, 'map_location': 'cpu'})  # weights were saved on a GPU
from chatterbox.mtl_tts import ChatterboxMultilingualTTS
m = ChatterboxMultilingualTTS.from_pretrained(device=torch.device("cpu"))
for k, t in json.loads((here / "lines.json").read_text("utf-8")).items():
    if only and k not in only: continue
    for s in seeds:
        torch.manual_seed(s); t0 = time.time()
        kw = {} if ref == "default" else {"audio_prompt_path": ref}  # default: the model's own built-in voice
        w = m.generate(t, language_id="en", exaggeration=float(__import__("os").environ.get("EXAG", ".45")), cfg_weight=float(__import__("os").environ.get("CFG", ".4")), temperature=.7, **kw)
        sf.write(out / f"{k}_{s}.wav", w.squeeze().numpy(), m.sr); print(k, s, f"{w.shape[-1]/m.sr:.1f}s audio in {time.time()-t0:.0f}s", flush=True)
