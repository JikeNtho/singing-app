// Shared multi-profile storage, used by both the Voice Profile tab and
// the Songs tab. Replaces the old single-profile localStorage key.

const Profiles = (() => {
  const PROFILES_KEY = 'singingAssistant.voiceProfiles';
  const ACTIVE_ID_KEY = 'singingAssistant.activeProfileId';
  const OLD_SINGLE_PROFILE_KEY = 'singingAssistant.voiceProfile';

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
  }

  // One-time migration from the original single-profile format.
  function migrate() {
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
      breakPointNote: null, breakPointFrequency: null,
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

  return { migrate, list, get, getActiveId, setActiveId, getActive, create, update, rename, remove };
})();

// Runs immediately (not on DOMContentLoaded) so that voice-profile.js and
// songs.js - which read profile data as soon as their own scripts run -
// never see the old single-profile format.
Profiles.migrate();
