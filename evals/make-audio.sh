#!/bin/sh
# Speaks evals/spoken.json with macOS voices (never Sarvam's own) and makes a noisy, phone-quality copy of each.
set -e
cd "$(dirname "$0")/.."
mkdir -p evals/audio
node -e '
  for (const c of JSON.parse(require("fs").readFileSync("evals/spoken.json", "utf8")))
    c.say.forEach((t, i) => console.log([`${c.id}-${i}`, c.voice, t].join("\t")));
' | while IFS="$(printf '\t')" read -r name voice text; do
  [ -f "evals/audio/$name.phone.wav" ] && continue
  say -v "$voice" -o "evals/audio/$name.aiff" "$text"
  afconvert -f WAVE -d LEI16@16000 -c 1 "evals/audio/$name.aiff" "evals/audio/$name.wav"
  afconvert -f WAVE -d LEI16@8000 -c 1 "evals/audio/$name.aiff" "evals/audio/$name.8k.wav"
  node evals/add-noise.mjs "evals/audio/$name.8k.wav" "evals/audio/$name.phone.wav"
  rm "evals/audio/$name.aiff" "evals/audio/$name.8k.wav"
done
