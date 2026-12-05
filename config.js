// Where the app's own login and storage live, when it has them.
//
// Fill these in from your Supabase project, under Settings -> API Keys.
// See SETUP.md for the five minutes of clicking.
//
// Either key format works here. Supabase is part-way through renaming
// them, so a project shows one or both:
//   sb_publishable_...   the current name ("publishable key")
//   eyJ...               the older name ("anon public key"), being retired
//
// Whichever it is, it is MEANT to be public -- it identifies the project,
// not you, and is safe in a page anyone can view. What protects the data is
// the row-level security in supabase-setup.sql, which lets each signed-in
// person read and write only their own rows. Never paste the "secret" or
// "service_role" key here: those bypass all of it.
//
// Left empty, the app still works -- it just keeps everything in this one
// browser, with no login and no sync. That is the local-development mode
// and it is also a perfectly good single-device app.

const Config = {
  SUPABASE_URL: 'https://xewdqdmljyotjjufkwyl.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_T6LCeYLxc04RqGfaWIAtYg_eT34ovf6',

  // Pinned on purpose: an unpinned CDN URL can change under the app
  // without warning, and a login that breaks silently is the worst kind.
  SUPABASE_JS: 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/+esm',
};

Config.configured = Boolean(Config.SUPABASE_URL && Config.SUPABASE_ANON_KEY);

if (typeof module !== 'undefined') module.exports = Config;
