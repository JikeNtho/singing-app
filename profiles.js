// Shared multi-profile storage, used by both the Voice Profile tab and
// the Songs tab. Replaces the old single-profile localStorage key.

const Profiles = (() => {
  const PROFILES_KEY = 'singingAssistant.voiceProfiles';
  const ACTIVE_ID_KEY = 'singingAssistant.activeProfileId';
  const OLD_SINGLE_PROFILE_KEY = 'singingAssistant.voiceProfile';
  const SCHEMA_VERSION_KEY = 'singingAssistant.profileSchemaVersion';
  const SCHEMA_VERSION = 2; // 2 = two passaggi instead of one break point
  // When this device last changed its profiles. The account carries the
  // same stamp, and the later of the two wins when a device signs in.
  const UPDATED_AT_KEY = 'singingAssistant.profilesUpdatedAt';

  const watchers = [];
  function announce() {
    watchers.forEach((fn) => { try { fn(); } catch (err) { /* keep going */ } });
  }

  function generateId() {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function readRaw() {
    try {
      const raw = localStorage.getItem(PROFILES_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (err) {
      return null;
    }
  }

  function writeRaw(profiles) {
    localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles));
    localStorage.setItem(UPDATED_AT_KEY, new Date().toISOString());
    announce();
  }

  function updatedAt() {
    return localStorage.getItem(UPDATED_AT_KEY) || '';
  }

  function onChange(fn) {
    watchers.push(fn);
  }

  // Used only when the account's copy wins: it takes the account's stamp
  // rather than a fresh one, so this device does not then look newer and
  // push the same list straight back.
  function replaceAll(profiles, activeId, stamp) {
    localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles || []));
    if (activeId) localStorage.setItem(ACTIVE_ID_KEY, activeId);
    localStorage.setItem(UPDATED_AT_KEY, stamp || new Date().toISOString());
    announce();
  }

  // Migration 1: the original single-profile format -> a list of named profiles.
  function migrateToList() {
    if (readRaw() !== null) return;
    let migrated = [];
    try {
      const oldRaw = localStorage.getItem(OLD_SINGLE_PROFILE_KEY);
      if (oldRaw) {
        const old = JSON.parse(oldRaw);
        const id = generateId();
        migrated = [{
          id,
          name: I18N.t('vpDefaultProfileName'),
          lowestNote: old.lowestNote, lowestFrequency: old.lowestFrequency,
          highestNote: old.highestNote, highestFrequency: old.highestFrequency,
          breakPointNote: old.breakPointNote, breakPointFrequency: old.breakPointFrequency,
          savedAt: old.savedAt,
        }];
        localStorage.setItem(ACTIVE_ID_KEY, id);
      }
    } catch (err) {
      migrated = [];
    }
    writeRaw(migrated);
    localStorage.removeItem(OLD_SINGLE_PROFILE_KEY);
  }

  // Picks the preset voice type whose range sits closest to this profile's,
  // so a migrated profile can be offered a plausible primo passaggio.
  function guessVoiceType(lowestNote, highestNote) {
    const low = lowestNote && PitchEngine.noteToFrequency(lowestNote);
    const high = highestNote && PitchEngine.noteToFrequency(highestNote);
    if (!low || !high) return null;
    const semis = (a, b) => Math.abs(12 * Math.log2(a / b));
    let best = null;
    let bestDistance = Infinity;
    VOICE_DEFAULTS.voiceTypes.forEach((type) => {
      const distance = semis(low, PitchEngine.noteToFrequency(type.low))
                     + semis(high, PitchEngine.noteToFrequency(type.high));
      if (distance < bestDistance) {
        bestDistance = distance;
        best = type;
      }
    });
    return best;
  }

  // Migration 2: one break point -> primo + secondo passaggio.
  //
  // The old single value maps to the SECONDO, not the primo: what a singer
  // marks when told "tap where your voice flips" is the upper transition.
  // The primo is suggested from the closest voice-type preset, and the
  // profile is flagged so the UI asks the user to confirm rather than
  // silently trusting a guess about their voice.
  function migrateToPassaggi() {
    const stored = parseInt(localStorage.getItem(SCHEMA_VERSION_KEY) || '1', 10);
    if (stored >= SCHEMA_VERSION) return;

    const profiles = list().map((p) => {
      if (p.primoNote || p.secondoNote) return p;
      const guess = guessVoiceType(p.lowestNote, p.highestNote);
      const hadBreakPoint = Boolean(p.breakPointNote);
      return {
        ...p,
        secondoNote: p.breakPointNote || (guess && guess.secondo) || null,
        secondoFrequency: p.breakPointFrequency
          || (guess && guess.secondo ? PitchEngine.noteToFrequency(guess.secondo) : null),
        primoNote: (guess && guess.primo) || null,
        primoFrequency: guess && guess.primo ? PitchEngine.noteToFrequency(guess.primo) : null,
        // Only ask for confirmation where there was something to migrate.
        needsPassaggioReview: hadBreakPoint || Boolean(guess),
      };
    });

    writeRaw(profiles);
    localStorage.setItem(SCHEMA_VERSION_KEY, String(SCHEMA_VERSION));
  }

  function migrate() {
    migrateToList();
    migrateToPassaggi();
  }

  function list() {
    return readRaw() || [];
  }

  function get(id) {
    return list().find((p) => p.id === id) || null;
  }

  function getActiveId() {
    const id = localStorage.getItem(ACTIVE_ID_KEY);
    if (id && get(id)) return id;
    const all = list();
    return all.length ? all[0].id : null;
  }

  function setActiveId(id) {
    localStorage.setItem(ACTIVE_ID_KEY, id);
    localStorage.setItem(UPDATED_AT_KEY, new Date().toISOString());
    announce();
  }

  function getActive() {
    const id = getActiveId();
    return id ? get(id) : null;
  }

  function create(name) {
    const profiles = list();
    const profile = {
      id: generateId(), name,
      lowestNote: null, lowestFrequency: null,
      highestNote: null, highestFrequency: null,
      primoNote: null, primoFrequency: null,
      secondoNote: null, secondoFrequency: null,
      needsPassaggioReview: false,
      savedAt: null,
    };
    profiles.push(profile);
    writeRaw(profiles);
    setActiveId(profile.id);
    return profile;
  }

  function update(id, fields) {
    const profiles = list();
    const index = profiles.findIndex((p) => p.id === id);
    if (index === -1) return;
    profiles[index] = { ...profiles[index], ...fields };
    writeRaw(profiles);
  }

  function rename(id, name) {
    update(id, { name });
  }

  function remove(id) {
    const profiles = list().filter((p) => p.id !== id);
    writeRaw(profiles);
    if (getActiveId() === id) {
      setActiveId(profiles.length ? profiles[0].id : null);
    }
  }

  return {
    migrate, list, get, getActiveId, setActiveId, getActive,
    create, update, rename, remove,
    updatedAt, onChange, replaceAll,
  };
})();

// Runs immediately (not on DOMContentLoaded) so that voice-profile.js and
// songs.js - which read profile data as soon as their own scripts run -
// never see the old single-profile format.
Profiles.migrate();
