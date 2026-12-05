# Putting the app on the web, with logins

This turns the app into a normal website at an address like
`https://yourname.github.io/singing-app/` that you and your friends can open
on any phone, each with their own account and their own songbook.

Everything here is clicking in a browser — there is nothing to install and
no commands to type. Set aside about twenty minutes.

Two things are worth knowing before you start:

- **The app already works without any of this.** Opened as a plain file or
  through the local server, it keeps everything in that one browser. The
  login only adds the ability to use it on several devices and to share it.
- **The website has to be HTTPS for the microphone to work**, which is why
  GitHub Pages rather than just emailing the files around. The tuner needs
  the mic, and browsers refuse mic access on plain `http://`.

---

## Part 1 — Make the Supabase project (about 5 minutes)

Supabase is the free service that will hold the accounts and the songbooks.

1. Go to <https://supabase.com> and sign up (the free tier is plenty — it
   allows far more than a few friends' songbooks).
2. Click **New project**. Give it any name, e.g. `singing-app`. Choose a
   region near you. It will ask you to invent a **database password** —
   save it in your password manager; you will not need it for this app, but
   losing it is annoying later.
3. Wait a minute or two while it sets up.

### Create the table

4. In the left sidebar, click **SQL Editor**, then **New query**.
5. Open the file `supabase-setup.sql` from this folder, copy all of it, and
   paste it into the query box.
6. Click **Run**. It should say *Success*. That created one table and the
   rules that keep each person's songs private.

### Let friends sign up without an email round-trip

By default Supabase emails everyone a confirmation link before they can
sign in. For a handful of friends testing, that is mostly friction — and
Supabase's built-in email sending is rate-limited anyway.

7. Sidebar: **Authentication** → **Sign In / Providers** → **Email**.
8. Turn **Confirm email** *off*, and **Save**.

If you would rather keep confirmation on, leave it on — the app handles it
and tells people to check their mail. In that case also set
**Authentication → URL Configuration → Site URL** to your GitHub Pages
address from Part 3, or the link in the email will send them to the wrong
place.

### Copy the two values the app needs

9. Sidebar: **Project Settings** (the gear) → **API Keys**. Copy the
   **Project URL** shown there — it looks like
   `https://abcdefghijkl.supabase.co`. (On some projects the URL is under
   **Data API** instead, or behind the **Connect** button; it is the same
   value wherever it appears.)
10. On that same **API Keys** page, copy the public key. Supabase is
    part-way through renaming these, so you will see one of:
    - **Publishable key**, starting `sb_publishable_` — the current name
    - **`anon` / `public`**, a long string starting `eyJ` — the older name

    Either works. If both are offered, take the publishable one: the
    `anon` key is being retired during 2027.

> **Only that one key.** A key called **secret** or **service_role**
> bypasses every privacy rule and must never go into a web page. The
> publishable / anon key is designed to be public and is safe here.

---

## Part 2 — Put those two values into the app

Open `config.js` in this folder with any text editor (Notepad is fine) and
fill in the two empty quotes:

```js
const Config = {
  SUPABASE_URL: 'https://abcdefghijkl.supabase.co',
  SUPABASE_ANON_KEY: 'eyJhbGciOi..........',
```

Keep the quotes and the commas. Save the file.

You can check it right away on your computer: start the local server as
usual and open <http://localhost:8000>. Go to the **我 / Me** tab — there
should now be an **Account** box at the top. Create an account, add a song,
and it is saved to your account rather than just that browser.

---

## Part 3 — Put the files on GitHub Pages

1. Go to <https://github.com> and sign in (or sign up — free).
2. Click **+** (top right) → **New repository**.
   - **Name**: `singing-app`
   - **Public** (GitHub Pages needs public on the free plan)
   - Do **not** tick "Add a README".
   - Click **Create repository**.
3. On the next page click **uploading an existing file**.
4. Open this folder on your computer, select these files, and drag them
   into the browser window:

   ```
   index.html      style.css       config.js
   auth.js         auth-ui.js      cloud.js        dialog.js
   i18n.js         jianpu.js       lyrics.js       annotations.js
   pitch.js        live-pitch.js   profiles.js     voice-defaults.js
   voice-profile.js
   score-view.js   score-edit.js   score-ocr.js
   songbook.js     songdb.js
   ```

   You do not need the `test-*.js` files, `SETUP.md` or
   `supabase-setup.sql` — they are not part of the running app. Uploading
   them does no harm either.

5. Click **Commit changes**.
6. Go to the repository's **Settings** → **Pages** (left sidebar).
   - Under **Source**, choose **Deploy from a branch**.
   - **Branch**: `main`, folder `/ (root)`. Click **Save**.
7. Wait a minute, then reload that page. It will show your address:
   `https://<your-github-name>.github.io/singing-app/`

That address is the app. Open it on your phone.

### When you change something later

Repeat step 3–5 — **Add file → Upload files**, drag the changed files, and
commit. GitHub Pages redeploys in about a minute. If the phone still shows
the old version, pull down to refresh, or close the tab and reopen it.

---

## Part 4 — Check it on the phone

Worth doing in this order, because each step depends on the last:

1. Open the address. The songbook screen should appear.
2. **我 / Me** tab → create an account with your email and a password.
3. Add a song (or scan a 简谱) and check it appears in the list.
4. Open the same address on your computer, sign in with the same email —
   the song should be there.
5. **音准 / Tuner** tab → tap Start and allow the microphone. If the phone
   never asks for permission, the page is not on HTTPS — check the address
   starts with `https://`.
6. Send the address to a friend. They create their own account and see an
   empty songbook, not yours.

---

## If something does not work

**The Account box does not appear at all.**
`config.js` is still empty, or has a typo. Both values must be inside
quotes, and the URL must start with `https://`.

**"That did not work. Please try again."**
Usually the two values do not belong to the same project, or the SQL in
Part 1 was not run, or a **secret** key was pasted instead of the
publishable one. Re-check steps 5–6 and 9–10.

**Signing in works, but songs do not save.**
The SQL step did not run. Open Supabase → **Table Editor** and confirm
there is a `songs` table.

**A friend signs in and sees nothing.**
That is correct — each account has its own songbook. Songs are not shared
between accounts.

**The page looks right but every button does nothing.**
A file failed to upload. Check the repository file list against the list in
Part 3; a missing `.js` file does exactly this. The app shows a red banner
across the top when it cannot start, which is the quickest confirmation.

**Scanning a 简谱 asks for an API key.**
That is separate from the login. Scanning sends the photo to Claude and
needs your own Anthropic key, pasted in **我 / Me → Scanning setup**. It is
stored only in that browser, so each device needs it entered once. Friends
without a key can still use everything else, including songs you entered by
hand.

---

## What lives where, once this is set up

| Thing | Where it is kept |
|---|---|
| Songs | Your Supabase account — on every device you sign in on |
| Voice profiles | The browser on that device only |
| Language choice | The browser on that device only |
| Anthropic API key | The browser on that device only, never uploaded |

Voice profiles staying local is deliberate for now: a profile describes one
person's voice and is quick to re-enter, whereas a scanned songbook is not.
If you want profiles to follow the account too, that is a small addition.

**Backups still matter.** Phone browsers do clear site storage when they
run short of space, and that would take the voice profiles with it. **我 /
Me → Backup** exports everything to a file.
