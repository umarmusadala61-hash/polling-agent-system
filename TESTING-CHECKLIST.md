# Testing checklist (do on the live site; use throw-away test accounts)

## A. After Part 1 + deploy, BEFORE Part 2
- [ ] /admin/agents opens (admin login unchanged). Agents, Polling units, Assignment history tabs load.
- [ ] Existing agent shows the correct unit. Polling units tab shows it as "1 agent".
- [ ] /register: LGA list appears; choosing LGA fills wards; choosing ward fills units. The unit used by the existing agent is NOT listed.

## B. Registration (use 2 browsers or one normal + one private window)
- [ ] Register test agent 1 on unit X. Passcode shown. Login with it works.
- [ ] Unit X no longer appears on /register.
- [ ] Open /register in two windows, pick the SAME unit in both, submit one then the other: the second gets "Someone just registered that polling unit" and can choose another unit without retyping.
- [ ] Admin > Agents shows agent 1 as "Self-registered" at unit X.

## C. Admin actions
- [ ] Assign an unassigned test agent to unit X (occupied): allowed, warning shown. Polling units tab shows "2 agents".
- [ ] Unit X still absent from /register.
- [ ] Transfer agent 1 to unit Y. Agent 1's profile shows Y. History shows old and new unit and your reason.
- [ ] Remove agent 2 from X: agent 2 still listed (No unit). If X had nobody else, X reappears on /register.
- [ ] Remove an agent who has a submitted result: Admin > Results still shows that result.
- [ ] Removed agent logs in: profile says not assigned; Report incident / Submit result show the notice.
- [ ] Assignment history tab shows every action; per-agent History button filters.
- [ ] Add agent (admin) with a unit: agent can log in with the temporary password + passcode.

## D. After Part 2
- [ ] New self-registration still works. Admin "Add agent" still works.
- [ ] Transfer/assign/remove still work.
- [ ] Agent submits a result: it carries the agent's current unit.

## E. Existing features (regression)
- [ ] Dashboard loads with charts. Results page loads. Incident report + evidence upload work. Admin login/logout work.

Record any failure with the exact message and which step; send it to me.
