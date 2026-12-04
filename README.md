# Polling Unit Agent and Result Verification System

A static website (plain HTML, CSS and JavaScript, no build step) that uses Supabase for login, database and photo storage. Host it on Vercel.

## Pages
Public: `/` home, `/register`, `/login` (agent and admin), `/reset`
Agent portal (each on its own page): `/agent/profile`, `/agent/report`, `/agent/result`
Admin: `/admin/dashboard`, `/admin/agents`, `/admin/results`, `/admin/incidents`

## Setup (about 15 minutes)
1. **Supabase:** create a free project at supabase.com.
2. **Database:** open SQL Editor, paste all of `supabase/schema.sql`, run it.
3. **Email confirmation:** Authentication > Providers > Email > turn OFF "Confirm email" (registration and "Add agent" need an immediate session).
4. **Keys:** Project Settings > API. Copy the Project URL and the anon public key into `assets/js/config.js`. Also set `CONTACT_EMAIL` and `CONTACT_PHONE` (shown on "Forgot password").
5. **First admin:** Authentication > Users > Add user (your email and password). Then in SQL Editor run:
   `insert into public.admins (user_id) select id from auth.users where email = 'YOUR_EMAIL';`
6. **GitHub:** create a repository, upload everything in this folder, commit.
7. **Vercel:** Add New > Project > import the repository. Framework preset "Other", leave build command and output directory empty, Deploy.
8. **Password reset links:** in Supabase, Authentication > URL Configuration, set Site URL to your Vercel URL and add `https://YOUR-SITE/reset` to Redirect URLs.

To test locally: `npx serve .` from this folder (clean URLs such as `/login` need a server, not double-clicking the files).

## How it works
- Agent registers with name, username, email, password, LGA, ward and polling unit. A 6-character passcode is generated and shown once.
- Agent logs in with username or email, password and passcode. Admin logs in with email and password (the Admin tab).
- Incident reports carry an urgency level (low, medium, high, critical). Unreviewed high and critical incidents show as an alert on the dashboard; new incidents also pop up live. Tap an incident to see the narration and photo, set a status and notes, and press "Save event".
- Results received lists polling units by LGA, then ward, then unit, with the sheet photo and written figures. Units where two agents submitted different figures are marked "Mismatch".
- Photos are stored in a private bucket and shown through temporary signed links.

## Known limits (read before real use)
- **Not tested against a live Supabase project.** It was written and syntax-checked only. Check `@supabase/supabase-js` (pinned to 2.45.4 in each page) and the calls used (`signUp`, `signInWithPassword`, `rpc`, `createSignedUrls`, `channel().on('postgres_changes')`) against the current Supabase docs before relying on it.
- **Passcode:** it is checked after the password through a database function, and the portal pages check it in the browser. It is a second factor in practice but not a server-enforced one. Passcodes are stored as plain text so admins can see them, as requested.
- **Removing an agent from a polling unit** (Admin > Manage agents > Remove from unit) ends the assignment only. The account, results, incidents, evidence and feedback are kept. Deleting an agent *row* directly in Supabase still cascades to their results, incidents and feedback, so avoid that.
- **Username lookup** reveals the email linked to a username to anyone who asks. Acceptable for a demo, not for a public launch.
- Party columns (PDP, APC, ADC, Others) and the LGA list are sample values. Verify them.
- Before a real election: get a security review, check Nigerian data protection requirements, add backups, and confirm photo and database limits on your Supabase plan.

## Polling-unit assignment (added Dec 2026)
- Registration: agents choose LGA > ward > polling unit. Only units with no active agent are listed. The database enforces this (function `register_agent` plus a unique index), not just the dropdowns.
- Admin > Manage agents: **Agents** tab (assign, transfer, remove from unit, history), **Polling units** tab (who is at each unit, assign an agent there), **Assignment history** tab.
- Admins can put several agents on one unit. Self-registration is allowed only on units with no active agent.
- SQL lives in `supabase/migrations/`. Run Part 1, deploy the site, then run Part 2. See `ASSIGNMENT-INSTRUCTIONS.md`.
- `agents.lga/ward/pu` are a read-only copy of the active assignment (empty = not assigned). Do not edit them by hand; use the admin page.
- Checks run before delivery: SQL tested on a local PostgreSQL 16 replica; page logic tested headlessly with a mocked Supabase client. **Not yet tested on the live Supabase project.** Follow `TESTING-CHECKLIST.md`.
