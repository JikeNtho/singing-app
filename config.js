// Where the app's own login and storage live, when it has them.
//
// Fill these in from your Supabase project: Settings -> Data API shows the
// Project URL, and Settings -> API Keys shows the "anon public" key. See
// SETUP.md for the five minutes of clicking.
//
// The anon key is MEANT to be public -- it identifies the project, not you,
// and it is safe in a page anyone can view. What protects your data is the
// row-level security in supabase-setup.sql, which lets each signed-in
// person read and write only their own rows. Never paste the "service_role"
// key here: that one bypasses all of it.
//
// Left empty, the app still works -- it just keeps everything in this one
// browser, with no login and no sync. That is the local-development mode
// and it is also a perfectly good single-device app.

const Config = {
  SUPABASE_URL: '',
  SUPABASE_ANON_KEY: '',

  // Pinned on purpose: an unpinned CDN URL can change under the app
  // without warning, and a login that breaks silently is the worst kind.
  SUPABASE_JS: 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/+esm',
};

Config.configured = Boolean(Config.SUPABASE_URL && Config.SUPABASE_ANON_KEY);

if (typeof module !== 'undefined') module.exports = Config;
