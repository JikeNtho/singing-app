// Songbook storage in IndexedDB. Plain promise wrappers, no libraries.
//
// Two rules this file is written around, both of which bite hardest on iOS:
//   1. Resolve on transaction.oncomplete, never on a request's onsuccess.
//      A request can succeed and the transaction still abort afterwards,
//      which would silently lose a save.
//   2. Never await anything non-IDB inside a transaction callback. The
//      yielded microtask lets the transaction auto-commit, and subsequent
//      calls throw "transaction is not active". So every store call is
//      issued synchronously, and only the transaction itself is awaited.

const SongDB = (() => {
  const DB_NAME = 'singingAssistant';
  const DB_VERSION = 1;        // object-store layout
  const SCHEMA_VERSION = 1;    // record shape, stored per song

  let dbPromise = null;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('songs')) {
          db.createObjectStore('songs', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('songIndex')) {
          const store = db.createObjectStore('songIndex', { keyPath: 'id' });
          store.createIndex('by_updated', 'updatedAt');
        }
        if (!db.objectStoreNames.contains('images')) {
          const store = db.createObjectStore('images', { keyPath: 'id' });
          store.createIndex('by_song', 'songId');
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return dbPromise;
  }

  // Runs `fn(stores)` synchronously, then resolves once the whole
  // transaction commits. `fn` may stash request results in a closure.
  async function tx(storeNames, mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(storeNames, mode);
      const stores = {};
      (Array.isArray(storeNames) ? storeNames : [storeNames])
        .forEach((name) => { stores[name] = transaction.objectStore(name); });

      let result;
      try {
        result = fn(stores);
      } catch (err) {
        transaction.abort();
        reject(err);
        return;
      }
      transaction.oncomplete = () => resolve(result && result.value !== undefined ? result.value : result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error('transaction aborted'));
    });
  }

  // Wraps a single IDBRequest so its result can be collected inside `fn`.
  function box(request) {
    const holder = { value: undefined };
    request.onsuccess = () => { holder.value = request.result; };
    return holder;
  }

  function generateId() {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function summarize(song) {
    const needsReview = (song.lines || []).reduce(
      (n, line) => n + (line.notes || []).filter((note) => note.conf === 'low' || (note.warn || []).length).length,
      0
    );
    return {
      id: song.id,
      title: song.title || '',
      artist: song.artist || '',
      keyRaw: song.keyWritten ? song.keyWritten.raw : '',
      lineCount: (song.lines || []).length,
      needsReviewCount: needsReview,
      updatedAt: song.updatedAt,
    };
  }

  // Upgrades an older record shape in place. The no-op case exists now so
  // the hook is there before it is needed and old exports never orphan.
  function migrateSong(song) {
    if (!song) return song;
    if (!song.schemaVersion) song.schemaVersion = SCHEMA_VERSION;
    return song;
  }

  function newSong(fields) {
    const now = new Date().toISOString();
    return {
      id: generateId(),
      schemaVersion: SCHEMA_VERSION,
      title: '', artist: '',
      keyWritten: null,      // { markDegree, letter, accidental, tonicPc, raw }
      transposeSemis: 0,
      octaveShift: 0,
      timeSig: { num: 4, den: 4 },
      tempo: 0,              // 0 = not printed; playback falls back to 72
      lines: [],             // { id, text, notes: [...], label }
      annotations: [],
      source: { type: 'manual' },
      createdAt: now,
      updatedAt: now,
      ...fields,
    };
  }

  // Songs live wherever this copy of the app has somewhere better than
  // this one browser to put them, checked in order:
  //
  //   1. the artifact runtime's private per-viewer store, which exists
  //      only when the page IS a published Claude artifact. It already
  //      knows who the viewer is, so that build needs no login at all --
  //      and it is checked first for exactly that reason: filling in
  //      config.js must not push the artifact into asking for a password
  //      it never needed.
  //   2. a signed-in Supabase account (the hosted site), so a songbook
  //      follows the person between their phone and their laptop;
  //   3. neither -- and IndexedDB keeps them on this device.
  //
  // Both remote backends present the same doc().get/set/delete shape, so
  // there is one code path below rather than three.
  async function remoteCollection() {
    const runtime = await artifactCollection();
    if (runtime) return runtime;
    if (typeof Auth !== 'undefined' && Auth.available()) {
      await Auth.ready();
      const mine = Auth.songs();
      if (mine) return mine;
    }
    return null;
  }

  async function artifactCollection() {
    if (typeof Cloud === 'undefined') return null;
    if (!(await Cloud.online())) return null;
    const path = await Cloud.songsPath();
    const database = await Cloud.db();
    if (!path || !database) return null;
    return jsonCollection(database.collection(path));
  }

  // The artifact store holds plain values, so songs go in as JSON text.
  // Wrapping it here means putSong hands every backend the same object
  // and no caller has to know which one answered.
  function jsonCollection(collection) {
    return {
      doc(id) {
        const ref = collection.doc(id);
        return {
          get: () => ref.get(),
          set: (value) => ref.set({
            song: JSON.stringify(value.song),
            updatedAt: value.updatedAt,
          }),
          delete: () => ref.delete(),
        };
      },
      get: () => collection.get(),
    };
  }

  // The artifact store takes a JSON string; Supabase stores real jsonb.
  // Accept either, so one backend's rows are readable after an export and
  // import into the other.
  function decodeSong(value) {
    if (!value) return null;
    try {
      return migrateSong(typeof value === 'string' ? JSON.parse(value) : value);
    } catch (err) {
      return null;
    }
  }

  async function putSong(song) {
    const record = { ...song, updatedAt: new Date().toISOString() };
    if (!record.id) record.id = generateId();
    if (!record.schemaVersion) record.schemaVersion = SCHEMA_VERSION;

    const remote = await remoteCollection();
    if (remote) {
      await remote.doc(record.id).set({ song: record, updatedAt: record.updatedAt });
      return record;
    }
    // songs and songIndex are written in ONE transaction so they cannot diverge.
    await tx(['songs', 'songIndex'], 'readwrite', (s) => {
      s.songs.put(record);
      s.songIndex.put(summarize(record));
    });
    return record;
  }

  async function getSong(id) {
    const remote = await remoteCollection();
    if (remote) {
      const snap = await remote.doc(id).get();
      const data = snap.exists ? snap.data() : null;
      return data ? decodeSong(data.song) : null;
    }
    const song = await tx('songs', 'readonly', (s) => box(s.songs.get(id)));
    return migrateSong(song || null);
  }

  async function listSongs() {
    const remote = await remoteCollection();
    if (remote) {
      const snap = await remote.get();
      const rows = [];
      snap.docs.forEach((doc) => {
        const data = doc.data();
        const song = data ? decodeSong(data.song) : null;
        if (song) rows.push(summarize(song));
      });
      return rows.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    }
    const all = await tx('songIndex', 'readonly', (s) => box(s.songIndex.getAll()));
    return (all || []).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  }

  async function deleteSong(id) {
    const remote = await remoteCollection();
    if (remote) {
      await remote.doc(id).delete();
      return;
    }
    const imageIds = await tx('images', 'readonly', (s) => box(s.images.index('by_song').getAllKeys(id)));
    await tx(['songs', 'songIndex', 'images'], 'readwrite', (s) => {
      s.songs.delete(id);
      s.songIndex.delete(id);
      (imageIds || []).forEach((imageId) => s.images.delete(imageId));
    });
  }

  async function putImage({ songId, pageIndex, blob, width, height, mime }) {
    const id = generateId();
    await tx('images', 'readwrite', (s) => {
      s.images.put({ id, songId, pageIndex, blob, width, height, mime, createdAt: new Date().toISOString() });
    });
    return id;
  }

  async function listImages(songId) {
    const rows = await tx('images', 'readonly', (s) => box(s.images.index('by_song').getAll(songId)));
    return (rows || []).map(({ blob, ...rest }) => rest).sort((a, b) => a.pageIndex - b.pageIndex);
  }

  async function getImageBlob(id) {
    const row = await tx('images', 'readonly', (s) => box(s.images.get(id)));
    return row ? row.blob : null;
  }

  async function getMeta(key) {
    const row = await tx('meta', 'readonly', (s) => box(s.meta.get(key)));
    return row ? row.value : null;
  }

  async function setMeta(key, value) {
    await tx('meta', 'readwrite', (s) => { s.meta.put({ key, value }); });
  }

  // --- export / import: the only way to move a songbook between devices ---

  async function exportAll() {
    const summaries = await listSongs();
    const songs = [];
    for (const row of summaries) {
      const song = await getSong(row.id);
      if (song) songs.push(song);
    }
    await setMeta('lastExportedAt', new Date().toISOString());
    return {
      format: 'singing-assistant-songbook',
      version: 1,
      schemaVersion: SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      songs,
    };
  }

  async function importAll(data, { mode = 'merge' } = {}) {
    const parsed = typeof data === 'string' ? JSON.parse(data) : data;
    if (!parsed || parsed.format !== 'singing-assistant-songbook') {
      throw new Error('unrecognized-format');
    }
    const report = { added: 0, updated: 0, skipped: 0, errors: [] };
    for (const raw of parsed.songs || []) {
      try {
        const song = migrateSong({ ...raw });
        const existing = song.id ? await getSong(song.id) : null;
        if (existing && mode === 'keepNewer'
            && String(existing.updatedAt) >= String(song.updatedAt)) {
          report.skipped++;
          continue;
        }
        if (existing && mode === 'keepBoth') song.id = generateId();
        await putSong(song);
        if (existing && mode !== 'keepBoth') report.updated++; else report.added++;
      } catch (err) {
        report.errors.push(String(err && err.message ? err.message : err));
      }
    }
    return report;
  }

  return {
    open, newSong, putSong, getSong, listSongs, deleteSong, remoteCollection,
    putImage, listImages, getImageBlob,
    getMeta, setMeta, exportAll, importAll,
    generateId, summarize, SCHEMA_VERSION,
  };
})();

if (typeof module !== 'undefined') module.exports = SongDB;
