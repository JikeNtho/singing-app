"""Stage A (fast metadata + lyrics lookup) and Stage B (slow audio
analysis) logic. Stage B always runs inside backend/data/tmp/{song_id}/
and that directory is deleted when it's done, success or failure -
only small derived data (lyric lines + zones) is kept in the DB."""

import json
import math
import os
import re
import shutil
import time
import traceback

import numpy as np
import requests

from . import db

TMP_ROOT = os.path.join(os.path.dirname(__file__), "data", "tmp")
LRCLIB_BASE = "https://lrclib.net/api"

# ----------------------------------------------------------------------
# Stage A: title parsing + lyrics lookup
# ----------------------------------------------------------------------

_TAG_PATTERN = re.compile(r"\([^)]*\)|\[[^\]]*\]")
_SUFFIX_KEYWORDS = re.compile(
    r"\b(official( music)? video|official audio|lyrics?( video)?|m/?v|hd|4k|"
    r"remaster(ed)?|visualizer|audio only|full song|with lyrics)\b",
    re.IGNORECASE,
)
_SEPARATORS = re.compile(r"\s[-–—|]\s")

# Word/character tokenizer for per-word coloring: CJK characters (Han,
# Hiragana/Katakana, Hangul) are each their own token - there's usually no
# whitespace between them and each is roughly one sung syllable/note in
# practice - while runs of anything else (Latin words, digits, punctuation)
# are kept together as one token. Whitespace itself is not a token; it's
# left as an uncolored gap when rendering.
_CJK_CHAR = "一-鿿㐀-䶿぀-ヿ가-힯"
_TOKEN_PATTERN = re.compile(f"[{_CJK_CHAR}]|[^\\s{_CJK_CHAR}]+")


def parse_title_artist(raw_title):
    """Best-effort split of a messy YouTube title into (artist, title).
    Always just a guess - the UI shows both fields as editable text."""
    cleaned = _TAG_PATTERN.sub("", raw_title or "")
    cleaned = _SUFFIX_KEYWORDS.sub("", cleaned)
    cleaned = re.sub(r"\s{2,}", " ", cleaned).strip(" -–—|:")
    parts = _SEPARATORS.split(cleaned, maxsplit=1)
    if len(parts) == 2:
        return parts[0].strip(), parts[1].strip()
    return "", cleaned.strip()


def fetch_video_metadata(youtube_url):
    """Metadata only, no download - should take a couple of seconds."""
    import yt_dlp

    opts = {"quiet": True, "skip_download": True, "noplaylist": True}
    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(youtube_url, download=False)

    artist = info.get("artist") or ""
    track = info.get("track") or ""
    if not (artist and track):
        guessed_artist, guessed_title = parse_title_artist(info.get("title", ""))
        artist = artist or guessed_artist
        track = track or guessed_title

    thumbnail = info.get("thumbnail")
    return {
        "video_id": info.get("id"),
        "guessed_title": track or info.get("title", ""),
        "guessed_artist": artist,
        "duration_seconds": info.get("duration"),
        "thumbnail_url": thumbnail,
    }


_LRC_LINE = re.compile(r"^\[(\d+):(\d+(?:\.\d+)?)\](.*)$")


def _parse_lrc(synced_lyrics):
    lines = []
    for raw_line in synced_lyrics.splitlines():
        match = _LRC_LINE.match(raw_line.strip())
        if not match:
            continue
        minutes, seconds, text = match.groups()
        start_time = int(minutes) * 60 + float(seconds)
        text = text.strip()
        if text:
            lines.append({"start_time": start_time, "text": text})
    return lines


def search_lyrics(title, artist):
    """Returns (lyrics_type, lines_or_text) where lyrics_type is
    'synced' (lines_or_text = list of {start_time, text}),
    'plain' (lines_or_text = list of plain text lines), or
    'none' (lines_or_text = None)."""
    params = {"track_name": title, "artist_name": artist}
    try:
        resp = requests.get(f"{LRCLIB_BASE}/get", params=params, timeout=10)
        if resp.status_code == 200:
            data = resp.json()
            if data.get("syncedLyrics"):
                return "synced", _parse_lrc(data["syncedLyrics"])
            if data.get("plainLyrics"):
                return "plain", [l for l in data["plainLyrics"].splitlines() if l.strip()]
    except requests.RequestException:
        pass

    try:
        resp = requests.get(f"{LRCLIB_BASE}/search", params=params, timeout=10)
        if resp.status_code == 200:
            results = resp.json()
            if results:
                candidate = results[0]
                if candidate.get("syncedLyrics"):
                    return "synced", _parse_lrc(candidate["syncedLyrics"])
                if candidate.get("plainLyrics"):
                    return "plain", [l for l in candidate["plainLyrics"].splitlines() if l.strip()]
    except requests.RequestException:
        pass

    return "none", None


# ----------------------------------------------------------------------
# Stage B: download, separate, extract pitch, bucket zones
# ----------------------------------------------------------------------

def _download_audio(youtube_url, work_dir):
    import yt_dlp

    out_template = os.path.join(work_dir, "source.%(ext)s")
    opts = {
        "quiet": True,
        "format": "bestaudio/best",
        "outtmpl": out_template,
        "noplaylist": True,
        "postprocessors": [{
            "key": "FFmpegExtractAudio",
            "preferredcodec": "wav",
            "preferredquality": "192",
        }],
    }
    with yt_dlp.YoutubeDL(opts) as ydl:
        ydl.download([youtube_url])

    wav_path = os.path.join(work_dir, "source.wav")
    if not os.path.exists(wav_path):
        raise RuntimeError("Audio download did not produce a .wav file")
    return wav_path


def _separate_vocals(wav_path, work_dir):
    """Runs Demucs's two-stem (vocals/no_vocals) model, returns the
    isolated vocal track's path."""
    import demucs.separate

    demucs.separate.main([
        "--two-stems", "vocals",
        "-n", "htdemucs",
        "-o", work_dir,
        wav_path,
    ])

    base = os.path.splitext(os.path.basename(wav_path))[0]
    vocals_path = os.path.join(work_dir, "htdemucs", base, "vocals.wav")
    if not os.path.exists(vocals_path):
        raise RuntimeError("Demucs did not produce a vocals.wav file")
    return vocals_path


def _extract_pitch_curve(vocals_path):
    """Returns (times, f0, voiced_flags) arrays via librosa's pyin -
    a well-established monophonic pitch tracker, more robust here than
    reimplementing the in-browser autocorrelation detector in Python."""
    import librosa

    y, sr = librosa.load(vocals_path, sr=None, mono=True)
    f0, voiced_flag, _ = librosa.pyin(
        y,
        fmin=librosa.note_to_hz("C2"),
        fmax=librosa.note_to_hz("C6"),
        sr=sr,
    )
    hop_length = 512  # librosa.pyin's default
    times = librosa.times_like(f0, sr=sr, hop_length=hop_length)
    return times, f0, voiced_flag


def _zone_for_window(times, f0, voiced_flag, start_time, end_time, break_hz):
    mask = (times >= start_time) & (times < end_time) & voiced_flag & ~np.isnan(f0)
    samples = f0[mask]
    if samples.size == 0:
        return "instrumental"

    representative_freq = float(np.median(samples))
    semitone_distance = 12 * math.log2(representative_freq / break_hz)
    if abs(semitone_distance) <= 2.0:
        return "mixed"
    return "chest" if semitone_distance < 0 else "head"


def _words_for_line(times, f0, voiced_flag, line_text, line_start, line_end, break_hz):
    """Splits a lyric line into word/character tokens and estimates each
    one's zone by proportionally dividing the line's known time window
    by character position - lrclib only gives one timestamp per line, so
    there's no real per-word timing to read; this is a heuristic."""
    total_len = len(line_text) or 1
    words = []
    for match in _TOKEN_PATTERN.finditer(line_text):
        token_start = line_start + (match.start() / total_len) * (line_end - line_start)
        token_end = line_start + (match.end() / total_len) * (line_end - line_start)
        zone = _zone_for_window(times, f0, voiced_flag, token_start, token_end, break_hz)
        words.append({"start_char": match.start(), "end_char": match.end(), "zone": zone})
    return words


def _resolve_break_hz(profile):
    lowest = profile.get("lowestFrequency")
    highest = profile.get("highestFrequency")
    break_hz = profile.get("breakPointFrequency")
    if break_hz:
        return break_hz, False
    if lowest and highest:
        return math.sqrt(lowest * highest), True
    # No profile at all - fall back to a generic mid-range reference
    # so the pipeline doesn't crash; the UI should already discourage
    # running analysis without a saved profile.
    return 220.0, True


def run_stage_b(song_id):
    song = db.get_song(song_id)
    if song is None:
        return

    work_dir = os.path.join(TMP_ROOT, str(song_id))
    os.makedirs(work_dir, exist_ok=True)

    try:
        db.update_song(song_id, status="downloading")
        wav_path = _download_audio(song["youtube_url"], work_dir)

        db.update_song(song_id, status="separating")
        vocals_path = _separate_vocals(wav_path, work_dir)

        db.update_song(song_id, status="extracting_pitch")
        times, f0, voiced_flag = _extract_pitch_curve(vocals_path)

        db.update_song(song_id, status="computing_zones")
        lyrics_type = song["lyrics_type"]
        raw_lines = json.loads(song["lyrics_raw"]) if song["lyrics_raw"] else []

        profile = {
            "lowestFrequency": song.get("profile_lowest_hz"),
            "highestFrequency": song.get("profile_highest_hz"),
            "breakPointFrequency": song.get("profile_break_hz"),
        }
        break_hz, is_estimated = _resolve_break_hz(profile)
        db.update_song(song_id, break_point_is_estimated=1 if is_estimated else 0, resolved_break_hz=break_hz)

        duration = song.get("duration_seconds") or (times[-1] if len(times) else 0.0)

        lines_to_store = []
        words_to_store = []
        if lyrics_type == "synced":
            for i, line in enumerate(raw_lines):
                start_time = line["start_time"]
                end_time = raw_lines[i + 1]["start_time"] if i + 1 < len(raw_lines) else duration
                zone = _zone_for_window(times, f0, voiced_flag, start_time, end_time, break_hz)
                lines_to_store.append({
                    "line_index": i,
                    "start_time": start_time,
                    "end_time": end_time,
                    "text": line["text"],
                    "zone": zone,
                })
                for word in _words_for_line(times, f0, voiced_flag, line["text"], start_time, end_time, break_hz):
                    words_to_store.append({"line_index": i, **word})
        else:
            # plain or manually-pasted lyrics: no timing available, so
            # every line is shown unscored rather than guessed at (and
            # there's nothing to subdivide into words either).
            for i, text in enumerate(raw_lines):
                lines_to_store.append({
                    "line_index": i, "start_time": 0.0, "end_time": 0.0,
                    "text": text, "zone": "unknown",
                })

        db.replace_lyric_lines(song_id, lines_to_store)
        db.replace_lyric_words(song_id, words_to_store)
        db.update_song(song_id, status="done")

    except Exception as exc:  # noqa: BLE001 - want to surface any failure to the UI
        traceback.print_exc()
        db.update_song(song_id, status="error", error_message=str(exc)[:500])

    finally:
        for attempt in range(2):
            try:
                shutil.rmtree(work_dir, ignore_errors=(attempt == 1))
                break
            except OSError:
                time.sleep(1)
