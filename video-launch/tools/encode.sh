#!/bin/bash
# bash encode.sh shot1 shot2 … : raw/<shot>/f00001.jpg… (captured at 4K) → film/assets/clips/<shot>.mp4 (1080p, 30 fps, near-lossless, seekable)
# The 4K frames are shrunk with a Lanczos filter: that 2x supersampling smooths edges and keeps textures sharp.
cd "$(dirname "$0")/.." && mkdir -p film/assets/clips
for s in "$@"; do
  ffmpeg -v error -y -framerate 30 -i "raw/$s/f%05d.jpg" -vf "scale=1920:1080:flags=lanczos,unsharp=5:5:0.35" -c:v libx264 -crf 12 -preset slow -pix_fmt yuv420p -g 15 -movflags +faststart "film/assets/clips/$s.mp4" && echo "$s $(ffprobe -v error -show_entries format=duration -of csv=p=0 film/assets/clips/$s.mp4)s"
done
