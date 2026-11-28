# Singing Assistant — Prototype 原型

Live pitch, voice profile, and a "Songs" notebook that analyzes a YouTube song's lyrics and
color-codes them by vocal technique relative to your own voice.

The first two tabs (Live Pitch, Voice Profile) are plain HTML/JS — no installs needed beyond
what's already on this machine. The **Songs tab needs a local Python backend** (see its own
setup section below) since it downloads audio, separates vocals, and extracts pitch — work a
browser can't do on its own.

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

## Songs tab setup (one-time) 歌曲标签页设置（一次性）

The Songs tab needs a second local server — a Python backend — running alongside the one above.
This is a heavier setup than the rest of the app, so budget some time for it.

1. **Install ffmpeg** (PowerShell): `winget install --id=Gyan.FFmpeg -e`. **Close and reopen your
   terminal** afterward so it picks up the new PATH, then check it worked: `ffmpeg -version`.
2. **Create a Python virtual environment** for the backend (keeps its packages separate from
   anything else on your machine — if something ever breaks, you can delete this folder and start
   over): from the `singing-app` folder, run `python -m venv backend\venv`, then activate it:
   `backend\venv\Scripts\Activate.ps1`. If PowerShell blocks this with an execution-policy error,
   run `Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned` once, then try again.
   You'll know it worked because your prompt starts with `(venv)`.
3. **Install the backend's packages**: `pip install -r backend/requirements.txt`. This pulls in
   PyTorch (a few GB) for the vocal-separation model — on a normal connection this can take a
   while. Let it finish.
4. **Run both servers**, each in its own terminal window:
   - Terminal 1 (unchanged): `python -m http.server 8000` from the `singing-app` folder.
   - Terminal 2 (new): with the venv active, from the `singing-app` folder (not inside `backend/`):
     `uvicorn backend.main:app --port 8800`.
5. Open `http://localhost:8000`, go to the **Songs** tab, click **+ New Song**, and paste a
   YouTube link.

**What to expect:**
- The first time you analyze a song, the vocal-separation model's weights get downloaded
  automatically (one-time, needs internet) — the very first analysis will be slower than later ones.
- Each song takes a few minutes to analyze (it's running on your CPU, not a specialized chip).
- Both the YouTube download and the lyrics lookup need a working internet connection.
- Closing either terminal window stops that server — both need to stay open while you use the app.
- yt-dlp (the YouTube-downloading piece) occasionally breaks when YouTube changes something; if
  song lookup suddenly stops working, try `backend\venv\Scripts\pip install -U yt-dlp`.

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
