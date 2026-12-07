// Keeps the voice profiles with the account, so the colours on a score
// mean the same thing on the phone as on the laptop.
//
// Profiles stay in localStorage and the Profiles API stays synchronous,
// because every caller reads them while rendering - ScoreView asks for the
// active profile on its way to drawing a line. Making that asynchronous
// would reach into every screen. So localStorage remains the working copy
// and this mirrors it to the account: push when it changes here, pull when
// the account's copy is newer.
//
// The whole list is one unit, and the later stamp wins. Merging profile by
// profile would be defensible, but it would also let two devices end up
// with lists neither person chose, and a voice profile is edited rarely
// and by one person. Last-save-wins is the behaviour that can be
// explained in a sentence.

const ProfileSync = (() => {
  const KEY = 'voiceProfiles';
  const DEBOUNCE_MS = 900;
  // Which account this device's list belongs to. It decides one thing:
  // whether an empty account gets seeded from here. Someone who measured
  // their voice before making an account should keep that profile when
  // they sign up - but a friend signing into THEIR account on this phone
  // should not be handed someone else's voice.
  const OWNER_KEY = 'singingAssistant.profilesSyncedTo';

  let pushTimer = null;
  let applyingRemote = false;   // stops a pull from pushing itself back
  let attached = false;
  let lastError = null;

  function connected() {
    return typeof Auth !== 'undefined' && Auth.available() && Auth.user();
  }

  function owner() {
    try { return localStorage.getItem(OWNER_KEY) || ''; } catch (err) { return ''; }
  }

  function setOwner(id) {
    try { localStorage.setItem(OWNER_KEY, id || ''); } catch (err) { /* private mode */ }
  }

  function localSnapshot() {
    return {
      profiles: Profiles.list(),
      activeId: Profiles.getActiveId(),
      updatedAt: Profiles.updatedAt() || new Date().toISOString(),
    };
  }

  async function push() {
    if (!connected()) return { action: 'offline' };
    const snapshot = localSnapshot();
    try {
      await Auth.saveSettings({ [KEY]: snapshot });
      setOwner(Auth.user().id);
      lastError = null;
      return { action: 'pushed', count: snapshot.profiles.length };
    } catch (err) {
      // A failed push is not worth interrupting anyone over: the profiles
      // are safe on this device, and the next change tries again.
      lastError = String(err && err.message ? err.message : err);
      return { action: 'failed', error: lastError };
    }
  }

  function schedulePush() {
    if (applyingRemote || !connected()) return;
    // An edit made while signed in belongs to the signed-in account, even
    // if the list arrived from somewhere else.
    setOwner(Auth.user().id);
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(() => { pushTimer = null; push(); }, DEBOUNCE_MS);
  }

  // Called when someone signs in, and when a session is restored on load.
  async function reconcile() {
    if (!connected()) return { action: 'offline' };

    const settings = Auth.settings() || {};
    const remote = settings[KEY];
    const local = localSnapshot();
    const remoteHas = Boolean(remote && (remote.profiles || []).length);
    const localHas = local.profiles.length > 0;

    // Nothing up there yet. This device seeds the account only if its list
    // is not already somebody else's - see OWNER_KEY.
    if (!remoteHas) {
      if (!localHas) return { action: 'nothing' };
      const belongsTo = owner();
      if (belongsTo && belongsTo !== Auth.user().id) return { action: 'not-mine' };
      return push();
    }

    // Nothing here, or the account was saved later: take the account's.
    const remoteAt = String(remote.updatedAt || '');
    if (!localHas || remoteAt > String(local.updatedAt)) {
      applyingRemote = true;
      try {
        Profiles.replaceAll(remote.profiles, remote.activeId, remote.updatedAt);
      } finally {
        applyingRemote = false;
      }
      setOwner(Auth.user().id);
      return { action: 'pulled', count: remote.profiles.length };
    }

    if (String(local.updatedAt) > remoteAt) return push();
    setOwner(Auth.user().id);
    return { action: 'same' };
  }

  // Wired once. Later sign-ins and sign-outs come through Auth.onChange.
  function attach() {
    if (attached) return;
    attached = true;
    Profiles.onChange(schedulePush);
  }

  return { attach, reconcile, push, lastError: () => lastError };
})();

if (typeof module !== 'undefined') module.exports = ProfileSync;
