# Singing Assistant — Prototype 原型

Step 1 (live pitch) + Step 2 (voice profile / range test) of the singing assistant idea.
No build tools, no installs needed beyond what's already on this machine.

## Run it locally 本地运行

1. Open a terminal in this folder (`singing-app`).
2. Run:
   ```
   python -m http.server 8000
   ```
3. Open `http://localhost:8000` in Chrome.
4. Click **Start 开始** on the "Live Pitch" tab, allow microphone access, and hum or sing a note —
   you should see the note name (e.g. "A4") and a pitch curve update live.
5. Switch to the "Voice Profile" tab. It has two modes:
   - **Test My Range**: click **Start Range Test**, glide slowly from your lowest comfortable note
     to your highest, and tap **Mark Break Point** at the moment you feel your voice flip between
     chest and head voice (the app does not try to detect this automatically — it just records
     whatever note you're singing when you tap). Click **Stop Test**, then **Save Profile**.
   - **Enter Manually**: pick an age group + voice type and click **Apply** to pre-fill a typical
     starting range, then adjust the lowest/highest/break-point dropdowns by hand and click
     **Save**. Useful if you already know your range or the mic test isn't working well.
6. Use the **中文 / EN** button in the top-right corner to switch the UI language at any time.

Stop the server with `Ctrl+C` in the terminal when done.

## Testing on your iPhone 在手机上测试

Mobile Safari requires a secure (`https://`) connection for microphone access — opening this
site via your computer's local network address (`http://192.168.x.x:8000`) will **not** work;
the mic permission prompt won't even appear. To test on your phone:

1. Create a GitHub repository and push this folder to it.
2. In the repo's **Settings → Pages**, enable GitHub Pages, deploying from the `main` branch root.
3. Wait a minute for it to build, then open the resulting `https://<your-username>.github.io/singing-app/`
   URL — first on your computer to confirm it works, then on your iPhone in Safari.
4. On the phone, you should see the normal "would like to access the microphone" prompt. If you
   don't see it, double check you're using the `https://...github.io` URL, not a local IP address.

## Known limitations 已知限制

- Pitch detection uses autocorrelation on your raw mic input — it assumes **one voice, no
  background music**, which matches the current scope (no song import yet).
- It can occasionally jump an octave on breathy/noisy input; a clarity threshold filters out most
  silence and noise, but isn't perfect.
- The "break point" (换声点) between chest and head voice is **self-marked**, not detected from
  audio — judging that from timbre automatically is a much harder problem, deferred for later.
- Your voice profile is saved only in this browser's local storage, **on this device**. It is not
  backed up or synced anywhere. If you clear browser data or switch browsers/devices, it's gone.
  This is a placeholder choice — worth revisiting once songs/accounts matter.
- The "typical range" defaults in the manual-entry picker come from commonly published vocal-range
  charts (soprano/mezzo/alto/tenor/baritone/bass, plus a child range before voice change) — they're
  a rough starting point, not a measurement of any individual, and real ranges vary a lot.

## What's next 下一步

Per the original idea doc's build order, later steps (not built yet) are: importing a song and
extracting its melody's pitch curve, overlaying it against your voice profile to flag hard
sections and suggest transposing, timestamped annotations/notes, and technique suggestions.
