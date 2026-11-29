from typing import Optional
from pydantic import BaseModel


class LookupRequest(BaseModel):
    youtube_url: str


class LookupResponse(BaseModel):
    song_id: int
    guessed_title: str
    guessed_artist: str
    duration_seconds: Optional[float] = None
    thumbnail_url: Optional[str] = None


class LyricsSearchRequest(BaseModel):
    title: str
    artist: str


class LyricsSearchResponse(BaseModel):
    match_found: bool
    lyrics_type: str  # 'synced' | 'plain' | 'none'
    preview_lines: list[str] = []
    needs_manual_paste: bool = False


class LyricsManualRequest(BaseModel):
    lyrics_text: str


class VoiceProfile(BaseModel):
    name: Optional[str] = None
    lowestFrequency: Optional[float] = None
    highestFrequency: Optional[float] = None
    breakPointFrequency: Optional[float] = None


class ProcessRequest(BaseModel):
    voice_profile: VoiceProfile


class NoteCreateRequest(BaseModel):
    line_index: int
    start_char: int
    end_char: int
    note_text: str
