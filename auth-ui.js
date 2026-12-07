// The account box in the 我 tab. Shows nothing at all unless config.js
// names a Supabase project, so the local and artifact builds are unchanged.
//
// Signing in or out changes which backend holds the songbook, so both
// refresh the song list rather than leaving the previous account's songs
// on screen -- a stale list after a sign-out would look like a data leak
// even though the rows were never re-read.

const AuthUI = (() => {
  let box, signedOut, signedIn, who, status, email, password, inSignIn, inSignUp, outBtn;
  let busy = false;

  function say(key, isError, vars) {
    if (!status) return;
    status.textContent = key ? I18N.t(key, vars) : '';
    status.classList.toggle('error', Boolean(isError));
  }

  function render() {
    const user = Auth.user();
    signedOut.hidden = Boolean(user);
    signedIn.hidden = !user;
    if (user) {
      who.textContent = `${I18N.t('authSignedInAs')} ${user.email}`;
      password.value = '';
    }
  }

  async function refreshSongs() {
    try {
      if (window.SongbookTab && window.SongbookTab.reload) await window.SongbookTab.reload();
    } catch (err) { /* the list redraws on the next visit anyway */ }
  }

  // Songs saved on this device before there was an account to save them to
  // go up now -- otherwise signing in would look like losing them. Says so
  // when it moved any, and stays quiet when there was nothing to move.
  // The voice profiles follow the account too: the colours on a score are
  // meaningless without the profile that defines them, so a second device
  // that signs in should not be asked to measure a voice again.
  async function syncProfiles() {
    if (typeof ProfileSync === 'undefined') return null;
    try {
      ProfileSync.attach();
      return await ProfileSync.reconcile();
    } catch (err) {
      return null;
    }
  }

  async function carryLocalSongsUp() {
    const user = Auth.user();
    if (!user) return;
    try {
      const report = await SongDB.syncLocalToRemote(user.id);
      if (report && report.uploaded) say('authUploaded', false, { n: report.uploaded });
    } catch (err) { /* the account's own songs are unaffected */ }
  }

  function setBusy(on) {
    busy = on;
    [inSignIn, inSignUp, outBtn].forEach((b) => { if (b) b.disabled = on; });
  }

  async function attempt(fn) {
    if (busy) return;
    const addr = email.value.trim();
    const pass = password.value;
    if (!addr || !pass) { say('authNeedBoth', true); return; }
    setBusy(true);
    say('authWorking');
    const result = await fn(addr, pass);
    setBusy(false);
    if (result.error) { say(result.error, true); return; }
    if (result.needsConfirmation) { say('authCheckMail'); render(); return; }
    say('');
    render();
    const profiles = await syncProfiles();
    await carryLocalSongsUp();
    await refreshSongs();
    // The songs message wins if there is one: it is the bigger surprise.
    if (profiles && profiles.action === 'pulled' && !status.textContent) {
      say('authProfilePulled', false, { n: profiles.count });
    }
  }

  function init() {
    box = document.getElementById('me-account');
    if (!box) return;
    if (typeof Auth === 'undefined' || !Auth.available()) return;   // stays hidden

    signedOut = document.getElementById('me-signed-out');
    signedIn = document.getElementById('me-signed-in');
    who = document.getElementById('auth-who');
    status = document.getElementById('auth-status');
    email = document.getElementById('auth-email');
    password = document.getElementById('auth-password');
    inSignIn = document.getElementById('auth-signin');
    inSignUp = document.getElementById('auth-signup');
    outBtn = document.getElementById('auth-signout');

    box.hidden = false;
    render();

    inSignIn.addEventListener('click', () => attempt(Auth.signIn));
    inSignUp.addEventListener('click', () => attempt(Auth.signUp));
    password.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); attempt(Auth.signIn); }
    });
    outBtn.addEventListener('click', async () => {
      if (busy) return;
      setBusy(true);
      await Auth.signOut();
      setBusy(false);
      say('authLocalOnly');
      render();
      await refreshSongs();
    });

    // A restored session arrives after the page has already drawn, so the
    // box starts in its signed-out state and corrects itself here.
    Auth.onChange(() => { render(); });
    Auth.ready().then(async (user) => {
      render();
      if (!user) return;
      await syncProfiles();
      await carryLocalSongsUp();
      await refreshSongs();
    });
  }

  return { init, render };
})();

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', AuthUI.init);
  } else {
    AuthUI.init();
  }
}

if (typeof module !== 'undefined') module.exports = AuthUI;
