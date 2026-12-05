// Bridges the app to the artifact runtime when it is published, and gets
// out of the way when it is not.
//
// Published, the page is opened by a signed-in person, so there is no login
// to build: identity, private per-person storage and access to Claude all
// come from the runtime. Run from a local file server none of that exists,
// so every accessor resolves null and the callers fall back to IndexedDB
// and the user's own API key.

const Cloud = (() => {
  let resolving = null;

  function detect() {
    if (resolving) return resolving;
    resolving = (async () => {
      const api = typeof window !== 'undefined' ? window.claude : null;
      if (!api || typeof api.use !== 'function') {
        return { db: null, user: null, sample: null, userId: null, online: false };
      }
      const get = async (name) => {
        try { return await api.use(name); } catch (err) { return null; }
      };
      const [db, user, sample] = await Promise.all([get('db'), get('user'), get('sample')]);
      let userId = null;
      if (user) {
        try { userId = await user.id(); } catch (err) { userId = null; }
      }
      return { db, user, sample, userId, online: Boolean(db && userId) };
    })();
    return resolving;
  }

  async function db() { return (await detect()).db; }
  async function user() { return (await detect()).user; }
  async function sample() { return (await detect()).sample; }
  async function userId() { return (await detect()).userId; }

  // True when songs should live in the shared store rather than this
  // browser: both a database and a known person are needed, since every
  // path is scoped to one.
  async function online() { return (await detect()).online; }

  // Each person's songs sit under data/users/<id>, which the runtime keeps
  // private - the artifact's owner cannot read another viewer's songbook.
  async function songsPath() {
    const id = await userId();
    return id ? `data/users/${id}` : null;
  }

  async function displayName() {
    const u = await user();
    if (!u) return '';
    try {
      const me = await u.me();
      return (me && me.name) || '';
    } catch (err) {
      return '';
    }
  }

  return { detect, db, user, sample, userId, online, songsPath, displayName };
})();

if (typeof module !== 'undefined') module.exports = Cloud;
