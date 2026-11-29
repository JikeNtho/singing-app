# Singing Assistant — Prototype 原型

A practice tool for singers. Plain HTML/CSS/JS — **nothing to install, no build step, no servers
beyond a one-line local file server**.

## Run it locally 本地运行

1. Open a terminal in this folder (`singing-app`).
2. Run:
   ```
   python -m http.server 8000
   ```
3. Open `http://localhost:8000` in Chrome.
4. Stop it with `Ctrl+C` when you're done.

Use the **中文 / EN** button in the top-right to switch languages at any time.

## What's here now

- **Live Pitch 实时音高** — allow microphone access, sing or hum, and see the note you're on
  (e.g. "A4") plus a live pitch curve.
- **Voice Profile 声音档案** — your vocal range, in multiple named profiles:
  - **Test My Range**: glide from your lowest comfortable note to your highest, marking where
    your voice flips between chest and head voice.
  - **Enter Manually**: pick an age group + voice type to pre-fill a typical range, then adjust.

## Using it on your phone 在手机上使用

Mobile Safari needs a secure (`https://`) connection for microphone access, so a local
`http://192.168.x.x:8000` address will **not** work. Push this folder to a GitHub repo and
enable **Settings → Pages** (deploy from `main`, root); the resulting
`https://<your-username>.github.io/singing-app/` URL works on the phone, microphone included.

## Known limitations 已知限制

- Pitch detection assumes **one voice, no background music**.
- It can occasionally jump an octave on breathy input; a clarity threshold filters most noise.
- Voice profiles are stored only in this browser, **on this device** — not backed up or synced.
- The "typical range" presets come from published vocal-range charts. They're a rough starting
  point, not a measurement of you.

## What's being built next 下一步

A score-driven practice songbook: photograph a **简谱**, have it transcribed into notes, and get
each lyric character colored by whether *you* would sing it in chest, mixed, or head voice —
with tap-to-hear playback, instant transposition, and your own annotations (发声位置辅助音,
换气口, and notes on any word).

The earlier YouTube-audio-analysis version of this (Demucs vocal separation + pitch extraction
behind a Python backend) has been removed. It couldn't run on a phone, its per-word pitch was
interpolated rather than exact, and it needed a multi-gigabyte install. Reading the score
instead is more accurate and needs no backend at all. That code remains in git history.

## A note on caching 关于缓存

Asset URLs in `index.html` carry a `?v=` version token. `python -m http.server`
sends no `Cache-Control` header, so browsers cache files on their own heuristics —
which means a changed `.js` can keep running as an old copy, with no visible error.
**Bump the token in `index.html` whenever a `.js` or `.css` file changes.** The audio
self-test on the Songbook tab prints each module's build marker so a stale copy is
identifiable rather than mysterious.
