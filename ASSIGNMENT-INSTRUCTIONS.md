# Installing polling-unit assignment (online only)

Order: **Backup > SQL Part 1 > upload files to GitHub > Vercel deploys > test > SQL Part 2 > test again.**
Never run Part 2 before the new site is live (it switches off the old registration path).

## Files changed / added
Changed: `register.html`, `admin/agents.html`, `agent/profile.html`, `agent/report.html`, `agent/result.html`, `assets/js/app.js`, `README.md`
Added: `supabase/migrations/20261203_assignments_part1_additive.sql`, `supabase/migrations/20261203_assignments_part2_lockdown.sql`, `ASSIGNMENT-INSTRUCTIONS.md`, `TESTING-CHECKLIST.md`
Untouched: login, admin login, dashboard, results, incidents, evidence, config.js, vercel.json, CSS.

## 1. Backup
GitHub repo page > green **Code** button > **Download ZIP**. Keep it.

## 2. Supabase: run Part 1
Supabase > SQL Editor > New query > paste the whole of `20261203_assignments_part1_additive.sql` > **Run**.
The last result table lists existing agents with no unit match. Empty = good.
Verify:
```sql
select (select count(*) from agent_assignments where ended_at is null) as active_assignments,
       (select count(*) from agents) as agents,
       (select count(*) from get_available_polling_units()) as open_units;
```

## 3. GitHub: upload
Repo page > **Add file > Upload files**. Drag the extracted folders/files from `changed-files-only` (keep the folder structure). Commit message: `Add polling-unit assignment`. Commit to `main`.

## 4. Vercel
Vercel > your project > Deployments. A new deployment starts by itself after the commit. Wait for **Ready**. If none starts: three dots on the latest deployment > Redeploy.

## 5. Test on the live site
Follow `TESTING-CHECKLIST.md`.

## 6. Supabase: run Part 2
Only after step 5 passes. SQL Editor > New query > paste `20261203_assignments_part2_lockdown.sql` > Run. Then repeat checklist sections C and D.

## Rollback
- Site: GitHub > Commits > open your commit > three dots > Revert, or re-upload the backup files.
- Part 2: `create policy agents_insert on public.agents for insert with check (id = auth.uid());` then `drop trigger if exists trg_guard_agent_unit_columns on public.agents; drop trigger if exists trg_enforce_result_unit on public.results;`
- Part 1 only adds objects. Nothing existing was removed.

## Optional cleanup (your decision)
The leftover import table: check `select count(*) from public."table";` and that `polling_units` is complete, then `drop table public."table";`.
