#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p .private
c++ -O2 -std=c++17 preview/render.cpp firmware/main/face.cpp -o .private/render
render() {
  .private/render 160 | ffmpeg -y -loglevel error -f rawvideo -pix_fmt rgb24 -s 360x360 -r 20 -i - "$@"
}
render -vf "select='eq(n,56)'" -frames:v 1 preview/screen.png
render -vf "select='eq(mod(n,32),24)',tile=5x1" -frames:v 1 preview/expressions.png
render -filter_complex "split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse=dither=none" -loop 0 preview/miss-minute.gif
