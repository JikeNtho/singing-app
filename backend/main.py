import json
import threading

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from . import db
from . import pipeline
from .models import (
    LookupRequest, LookupResponse,
    LyricsSearchRequest, LyricsSearchResponse, LyricsManualRequest,
    ProcessRequest, NoteCreateRequest,
)

app = FastAPI(title="Singing Assistant backend")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:8000", "http://127.0.0.1:8000"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def on_startup():
    db.init_db()
    db.recover_interrupted_jobs()


@app.post("/songs/lookup", response_model=LookupResponse)
def lookup(req: LookupRequest):
    try:
        meta = pipeline.fetch_video_metadata(req.youtube_url)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(400, f"Could not read that YouTube link: {exc}")

    song_id = db.create_song(
        youtube_url=req.youtube_url,
        video_id=meta["video_id"],
        guessed_title=meta["guessed_title"],
        guessed_artist=meta["guessed_artist"],
        duration_seconds=meta["duration_seconds"],
        thumbnail_url=meta["thumbnail_url"],
    )
    return LookupResponse(
        song_id=song_id,
        guessed_title=meta["guessed_title"],
        guessed_artist=meta["guessed_artist"],
        duration_seconds=meta["duration_seconds"],
        thumbnail_url=meta["thumbnail_url"],
    )


@app.post("/songs/{song_id}/lyrics-search", response_model=LyricsSearchResponse)
def lyrics_search(song_id: int, req: LyricsSearchRequest):
    song = db.get_song(song_id)
    if song is None:
        raise HTTPException(404, "Song not found")

    lyrics_type, lines_or_text = pipeline.search_lyrics(req.title, req.artist)
    db.update_song(song_id, title=req.title, artist=req.artist)

    if lyrics_type == "synced":
        db.update_song(song_id, lyrics_type="synced", lyrics_raw=json.dumps(lines_or_text))
        preview = [l["text"] for l in lines_or_text[:8]]
        return LyricsSearchResponse(match_found=True, lyrics_type="synced", preview_lines=preview)

    if lyrics_type == "plain":
        db.update_song(song_id, lyrics_type="plain", lyrics_raw=json.dumps(lines_or_text))
        return LyricsSearchResponse(
            match_found=True, lyrics_type="plain", preview_lines=lines_or_text[:8],
        )

    return LyricsSearchResponse(match_found=False, lyrics_type="none", needs_manual_paste=True)


@app.post("/songs/{song_id}/lyrics-manual", response_model=LyricsSearchResponse)
def lyrics_manual(song_id: int, req: LyricsManualRequest):
    song = db.get_song(song_id)
    if song is None:
        raise HTTPException(404, "Song not found")

    lines = [l for l in req.lyrics_text.splitlines() if l.strip()]
    if not lines:
        raise HTTPException(400, "Pasted lyrics were empty")

    db.update_song(song_id, lyrics_type="plain-manual", lyrics_raw=json.dumps(lines))
    return LyricsSearchResponse(match_found=True, lyrics_type="plain-manual", preview_lines=lines[:8])


@app.post("/songs/{song_id}/process")
def process(song_id: int, req: ProcessRequest):
    song = db.get_song(song_id)
    if song is None:
        raise HTTPException(404, "Song not found")
    if not song.get("lyrics_raw"):
        raise HTTPException(400, "Find lyrics for this song before starting analysis")
    if db.any_song_processing():
        raise HTTPException(409, "Another song is already being analyzed - please wait")

    db.update_song(
        song_id,
        status="pending",
        profile_name=req.voice_profile.name,
        profile_lowest_hz=req.voice_profile.lowestFrequency,
        profile_highest_hz=req.voice_profile.highestFrequency,
        profile_break_hz=req.voice_profile.breakPointFrequency,
    )
    thread = threading.Thread(target=pipeline.run_stage_b, args=(song_id,), daemon=True)
    thread.start()
    return {"status": "pending"}


@app.get("/songs")
def list_songs():
    return db.list_songs()


@app.get("/songs/{song_id}")
def get_song(song_id: int):
    song = db.get_song(song_id)
    if song is None:
        raise HTTPException(404, "Song not found")
    song["lyric_lines"] = db.get_lyric_lines(song_id)
    song["lyric_words"] = db.get_lyric_words(song_id)
    song["notes"] = db.get_notes(song_id)
    return song


@app.delete("/songs/{song_id}")
def delete_song(song_id: int):
    if db.get_song(song_id) is None:
        raise HTTPException(404, "Song not found")
    db.delete_song(song_id)
    return {"deleted": True}


@app.post("/songs/{song_id}/notes")
def create_note(song_id: int, req: NoteCreateRequest):
    song = db.get_song(song_id)
    if song is None:
        raise HTTPException(404, "Song not found")
    if req.start_char >= req.end_char:
        raise HTTPException(400, "start_char must be before end_char")
    line_indices = {line["line_index"] for line in db.get_lyric_lines(song_id)}
    if req.line_index not in line_indices:
        raise HTTPException(400, "line_index does not exist for this song")
    note_id = db.create_note(song_id, req.line_index, req.start_char, req.end_char, req.note_text)
    return {"id": note_id}


@app.delete("/songs/{song_id}/notes/{note_id}")
def delete_note(song_id: int, note_id: int):
    db.delete_note(song_id, note_id)
    return {"deleted": True}
