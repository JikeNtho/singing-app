// Login and per-person song storage for the standalone (GitHub Pages) app.
//
// This is the sibling of cloud.js. Published as a Claude artifact, identity
// and storage come from the runtime and there is no login to build. Hosted
// as an ordinary web page there is no runtime, so this module supplies both
// through Supabase -- which is why both exist rather than one replacing the
// other, and why either may be absent.
//
// Email and password rather than a magic link, deliberately: a magic link
// has to be opened in the same browser that asked for it, and on a phone
// the mail app usually opens its own in-app browser instead. The session
// then lands somewhere the person cannot see, which looks exactly like a
// broken login. A password works on the first try on any device.
//
// With config.js unfilled, available() is false and every caller falls
// back to this-browser-only storage. Nothing here throws in that case.

const Auth = (() => {
  let clientPromise = null;
  let session = null;
  let readyPromise = null;
  let factory = null;
  const listeners = [];

  function available() {
    return Boolean(factory) || (typeof Config !== 'undefined' && Config.configured);
  }

  // A seam for the tests: they hand in a stand-in client so this module's
  // real sign-in, error-mapping and storage code can be exercised without
  // a network or a live project. Nothing in the app calls it.
  function useClient(createFn) {
    factory = createFn;
    clientPromise = null;
    readyPromise = null;
    session = null;
  }

  async function client() {
    if (!available()) return null;
    if (clientPromise) return clientPromise;
    if (factory) {
      clientPromise = Promise.resolve(factory());
      return clientPromise;
    }
    clientPromise = (async () => {
      // Dynamic import inside a classic script: a <script type="module">
      // is deferred and would run after the other modules have already
      // initialized, so anything it published would arrive too late.
      const mod = await import(Config.SUPABASE_JS);
      return mod.createClient(Config.SUPABASE_URL, Config.SUPABASE_ANON_KEY, {
        auth: { persistSession: true, autoRefreshToken: true },
      });
    })().catch((err) => {
      clientPromise = null;          // let a later attempt retry the CDN
      throw err;
    });
    return clientPromise;
  }

  function notify() {
    const u = user();
    listeners.forEach((fn) => { try { fn(u); } catch (err) { /* keep going */ } });
  }

  // Restores an existing session and starts watching for changes. Safe to
  // call more than once; the work happens once.
  function ready() {
    if (readyPromise) return readyPromise;
    readyPromise = (async () => {
      if (!available()) return null;
      let sb;
      try {
        sb = await client();
      } catch (err) {
        return null;                 // offline or CDN blocked: local mode
      }
      try {
        const { data } = await sb.auth.getSession();
        session = (data && data.session) || null;
      } catch (err) {
        session = null;
      }
      sb.auth.onAuthStateChange((_event, next) => {
        session = next || null;
        notify();
      });
      return user();
    })();
    return readyPromise;
  }

  function user() {
    if (!session || !session.user) return null;
    return { id: session.user.id, email: session.user.email || '' };
  }

  function onChange(fn) {
    listeners.push(fn);
    return () => {
      const i = listeners.indexOf(fn);
      if (i >= 0) listeners.splice(i, 1);
    };
  }

  // Both sign-in paths return { ok } or { error } with a key the UI can
  // translate, rather than a raw Supabase message -- those are in English
  // and sometimes say more about the project than a tester needs to see.
  function mapError(err) {
    const msg = String((err && err.message) || err || '').toLowerCase();
    if (msg.includes('invalid login')) return 'authErrBadLogin';
    if (msg.includes('already registered') || msg.includes('already been registered')) return 'authErrExists';
    if (msg.includes('password') && msg.includes('6')) return 'authErrWeakPassword';
    if (msg.includes('email') && msg.includes('invalid')) return 'authErrBadEmail';
    if (msg.includes('rate') || msg.includes('too many')) return 'authErrRateLimit';
    if (msg.includes('confirm')) return 'authErrUnconfirmed';
    if (msg.includes('failed to fetch') || msg.includes('network')) return 'authErrNetwork';
    return 'authErrGeneric';
  }

  async function signIn(email, password) {
    try {
      const sb = await client();
      if (!sb) return { error: 'authErrGeneric' };
      const { data, error } = await sb.auth.signInWithPassword({
        email: String(email || '').trim(),
        password: String(password || ''),
      });
      if (error) return { error: mapError(error) };
      session = data.session || null;
      notify();
      return { ok: true };
    } catch (err) {
      return { error: mapError(err) };
    }
  }

  async function signUp(email, password) {
    try {
      const sb = await client();
      if (!sb) return { error: 'authErrGeneric' };
      const { data, error } = await sb.auth.signUp({
        email: String(email || '').trim(),
        password: String(password || ''),
      });
      if (error) return { error: mapError(error) };
      session = data.session || null;
      notify();
      // With email confirmation switched on, Supabase returns a user but
      // no session: the account exists and the person must click the link
      // in their mail before they can sign in. Say so rather than leaving
      // them on a form that looks like it failed.
      if (!session) return { ok: true, needsConfirmation: true };
      return { ok: true };
    } catch (err) {
      return { error: mapError(err) };
    }
  }

  async function signOut() {
    try {
      const sb = await client();
      if (sb) await sb.auth.signOut();
    } catch (err) { /* clearing local state below is what matters */ }
    session = null;
    notify();
  }

  // --- storage ---------------------------------------------------------
  //
  // Presents the same tiny shape songdb.js already uses for the artifact
  // runtime's store -- doc().get/set/delete and a collection get() -- so
  // the storage layer treats both backends the same way and gains no
  // second code path.
  //
  // One row per song, the song itself as jsonb. Row-level security in
  // supabase-setup.sql restricts every row to its owner, so user_id is
  // sent for the insert but never trusted as the filter.

  function songs() {
    const me = user();
    if (!me) return null;

    const table = async () => {
      const sb = await client();
      return sb ? sb.from('songs') : null;
    };

    return {
      doc(id) {
        return {
          async get() {
            const t = await table();
            if (!t) return { exists: false, data: () => null };
            const { data, error } = await t
              .select('song, updated_at')
              .eq('user_id', me.id).eq('id', id)
              .maybeSingle();
            if (error || !data) return { exists: false, data: () => null };
            return { exists: true, data: () => ({ song: data.song, updatedAt: data.updated_at }) };
          },
          async set(value) {
            const t = await table();
            if (!t) throw new Error('auth-storage-unavailable');
            const { error } = await t.upsert({
              id,
              user_id: me.id,
              song: value.song,
              updated_at: value.updatedAt || new Date().toISOString(),
            }, { onConflict: 'user_id,id' });
            if (error) throw new Error(error.message);
          },
          async delete() {
            const t = await table();
            if (!t) throw new Error('auth-storage-unavailable');
            const { error } = await t.delete().eq('user_id', me.id).eq('id', id);
            if (error) throw new Error(error.message);
          },
        };
      },
      async get() {
        const t = await table();
        if (!t) return { docs: [] };
        const { data, error } = await t
          .select('song, updated_at')
          .eq('user_id', me.id)
          .order('updated_at', { ascending: false });
        if (error) throw new Error(error.message);
        return {
          docs: (data || []).map((row) => ({
            data: () => ({ song: row.song, updatedAt: row.updated_at }),
          })),
        };
      },
    };
  }

  // --- small per-person settings ---------------------------------------
  //
  // The voice profiles ride on the account's own metadata rather than a
  // table of their own. The reason is practical: a table means another SQL
  // script to paste into the Supabase dashboard, and a profile is a few
  // hundred bytes. The cost is that this data travels inside the session
  // token, so it is for small things only - songs stay in their table.

  function settings() {
    const me = session && session.user;
    if (!me) return null;
    return (me.user_metadata && me.user_metadata.app) || {};
  }

  async function saveSettings(patch) {
    const sb = await client();
    if (!sb) throw new Error('auth-storage-unavailable');
    const next = { ...(settings() || {}), ...patch };
    const { data, error } = await sb.auth.updateUser({ data: { app: next } });
    if (error) throw new Error(error.message);
    // Keep the local copy current, so a read straight after a write does
    // not hand back what was there before.
    if (data && data.user) session = { ...(session || {}), user: data.user };
    return next;
  }

  return {
    available, ready, user, onChange, signIn, signUp, signOut, songs,
    settings, saveSettings, mapError, useClient,
  };
})();

if (typeof module !== 'undefined') module.exports = Auth;
