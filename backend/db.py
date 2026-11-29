"""SQLite helpers. Every function opens its own short-lived connection
(rather than sharing one across threads) so Stage B's background thread
never has to worry about sqlite3's thread-affinity rules."""

import sqlite3
import os
from datetime import datetime, timezone

DB_PATH = os.path.join(os.path.dirname(__file__), "data", "songs.db")

SCHEMA = """
CREATE TABLE IF NOT EXISTS songs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  youtube_url TEXT NOT NULL,
  video_id TEXT,
  guessed_title TEXT,
  guessed_artist TEXT,
  title TEXT,
  artist TEXT,
  duration_seconds REAL,
  thumbnail_url TEXT,
  lyrics_type TEXT,
  lyrics_raw TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN
    ('draft','pending','downloading','separating','extracting_pitch','computing_zones','done','error')),
  error_message TEXT,
  profile_name TEXT,
  profile_lowest_hz REAL,
  profile_highest_hz REAL,
  profile_break_hz REAL,
  resolved_break_hz REAL,
  break_point_is_estimated INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS lyric_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  song_id INTEGER NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
  line_index INTEGER NOT NULL,
  start_time REAL NOT NULL,
  end_time REAL NOT NULL,
  text TEXT NOT NULL,
  zone TEXT,
  UNIQUE(song_id, line_index)
);

-- Word/character-level breakdown within each lyric_lines row, only
-- populated for synced (timed) lyrics. start_char/end_char are offsets
-- into that line's own text, same coordinate system notes use.
CREATE TABLE IF NOT EXISTS lyric_words (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  song_id INTEGER NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
  line_index INTEGER NOT NULL,
  start_char INTEGER NOT NULL,
  end_char INTEGER NOT NULL,
  zone TEXT,
  UNIQUE(song_id, line_index, start_char)
);

CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  song_id INTEGER NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
  line_index INTEGER NOT NULL,
  start_char INTEGER NOT NULL,
  end_char INTEGER NOT NULL,
  note_text TEXT NOT NULL,
  created_at TEXT NOT NULL
);
"""


def now_iso():
    return datetime.now(timezone.utc).isoformat()


def get_conn():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.execute("PRAGMA foreign_keys = ON")
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    conn = get_conn()
    try:
        conn.executescript(SCHEMA)
        conn.commit()
        _migrate_add_missing_columns(conn)
    finally:
        conn.close()


def _migrate_add_missing_columns(conn):
    """CREATE TABLE IF NOT EXISTS doesn't add columns to a table that
    already existed from an earlier version of the schema - handle that
    here so upgrading doesn't require deleting the database."""
    existing = {row["name"] for row in conn.execute("PRAGMA table_info(songs)")}
    if "profile_name" not in existing:
        conn.execute("ALTER TABLE songs ADD COLUMN profile_name TEXT")
        conn.commit()
    if "resolved_break_hz" not in existing:
        conn.execute("ALTER TABLE songs ADD COLUMN resolved_break_hz REAL")
        conn.commit()


def recover_interrupted_jobs():
    """Any song still mid-processing when the backend last stopped is
    stuck forever otherwise - mark it as errored so the user can retry."""
    conn = get_conn()
    try:
        conn.execute(
            """UPDATE songs SET status='error',
               error_message='Interrupted - please retry', updated_at=?
               WHERE status IN ('pending','downloading','separating',
                                 'extracting_pitch','computing_zones')""",
            (now_iso(),),
        )
        conn.commit()
    finally:
        conn.close()


# --- songs ---

def create_song(youtube_url, video_id, guessed_title, guessed_artist,
                 duration_seconds, thumbnail_url):
    conn = get_conn()
    try:
        cur = conn.execute(
            """INSERT INTO songs
               (youtube_url, video_id, guessed_title, guessed_artist,
                title, artist, duration_seconds, thumbnail_url,
                status, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)""",
            (youtube_url, video_id, guessed_title, guessed_artist,
             guessed_title, guessed_artist, duration_seconds, thumbnail_url,
             now_iso(), now_iso()),
        )
        conn.commit()
        return cur.lastrowid
    finally:
        conn.close()


def update_song(song_id, **fields):
    if not fields:
        return
    fields["updated_at"] = now_iso()
    columns = ", ".join(f"{k} = ?" for k in fields)
    conn = get_conn()
    try:
        conn.execute(
            f"UPDATE songs SET {columns} WHERE id = ?",
            (*fields.values(), song_id),
        )
        conn.commit()
    finally:
        conn.close()


def get_song(song_id):
    conn = get_conn()
    try:
        row = conn.execute("SELECT * FROM songs WHERE id = ?", (song_id,)).fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def list_songs():
    conn = get_conn()
    try:
        rows = conn.execute(
            "SELECT id, title, artist, status, created_at, thumbnail_url "
            "FROM songs ORDER BY created_at DESC"
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def delete_song(song_id):
    conn = get_conn()
    try:
        conn.execute("DELETE FROM songs WHERE id = ?", (song_id,))
        conn.commit()
    finally:
        conn.close()


def any_song_processing():
    conn = get_conn()
    try:
        row = conn.execute(
            """SELECT id FROM songs WHERE status IN
               ('pending','downloading','separating','extracting_pitch','computing_zones')
               LIMIT 1"""
        ).fetchone()
        return row is not None
    finally:
        conn.close()


# --- lyric lines ---

def replace_lyric_lines(song_id, lines):
    """lines: list of {line_index, start_time, end_time, text, zone}"""
    conn = get_conn()
    try:
        conn.execute("DELETE FROM lyric_lines WHERE song_id = ?", (song_id,))
        conn.executemany(
            """INSERT INTO lyric_lines
               (song_id, line_index, start_time, end_time, text, zone)
               VALUES (?, ?, ?, ?, ?, ?)""",
            [(song_id, l["line_index"], l["start_time"], l["end_time"],
              l["text"], l.get("zone")) for l in lines],
        )
        conn.commit()
    finally:
        conn.close()


def get_lyric_lines(song_id):
    conn = get_conn()
    try:
        rows = conn.execute(
            "SELECT * FROM lyric_lines WHERE song_id = ? ORDER BY line_index",
            (song_id,),
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


# --- lyric words (word/character-level breakdown) ---

def replace_lyric_words(song_id, words):
    """words: list of {line_index, start_char, end_char, zone}"""
    conn = get_conn()
    try:
        conn.execute("DELETE FROM lyric_words WHERE song_id = ?", (song_id,))
        if words:
            conn.executemany(
                """INSERT INTO lyric_words (song_id, line_index, start_char, end_char, zone)
                   VALUES (?, ?, ?, ?, ?)""",
                [(song_id, w["line_index"], w["start_char"], w["end_char"], w.get("zone"))
                 for w in words],
            )
        conn.commit()
    finally:
        conn.close()


def get_lyric_words(song_id):
    conn = get_conn()
    try:
        rows = conn.execute(
            "SELECT * FROM lyric_words WHERE song_id = ? ORDER BY line_index, start_char",
            (song_id,),
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


# --- notes ---

def create_note(song_id, line_index, start_char, end_char, note_text):
    conn = get_conn()
    try:
        cur = conn.execute(
            """INSERT INTO notes (song_id, line_index, start_char, end_char, note_text, created_at)
               VALUES (?, ?, ?, ?, ?, ?)""",
            (song_id, line_index, start_char, end_char, note_text, now_iso()),
        )
        conn.commit()
        return cur.lastrowid
    finally:
        conn.close()


def get_notes(song_id):
    conn = get_conn()
    try:
        rows = conn.execute(
            "SELECT * FROM notes WHERE song_id = ? ORDER BY line_index, start_char",
            (song_id,),
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def delete_note(song_id, note_id):
    conn = get_conn()
    try:
        conn.execute("DELETE FROM notes WHERE id = ? AND song_id = ?", (note_id, song_id))
        conn.commit()
    finally:
        conn.close()
