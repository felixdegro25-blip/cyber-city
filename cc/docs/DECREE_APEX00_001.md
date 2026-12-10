# APEX-00 Decree 001: Task Delegation
Date: Thursday, December 10, 2026 (Europe/Berlin)
Issued by: Felix Degro (APEX-00), order "Gib das an die statt"
Status: ISSUED. Logged to cc/docs and cc/debate_logs/task_assignments_D001.json.

## Scope
The decree assigns six units to six tasks, one task per unit. Unit codes are proposed in this decree. They are not yet in the citizen roster or in cc/supervisor.ts.

## Unit assignments

1. GOV-COMMS-01 "Herold" (District 1 Governance)
   Task: Mailing and Calendar Center (new component). Architecture, message and event schema, D1 HUD panel mock, routing through a Governance approval step, tests.
   Constraint: no live email or calendar connection in this phase. Outbound mail requires Felix's explicit approval.

2. SYNC-08 "Patchwerk" (District 8 Update)
   Task: Canonical sync and Phase 1 PR. Sync cc/ to the GitHub repo through branch phase-1-sync, add a sync check, open a PR.
   Constraint: no merge without Felix. The root pointer files are already committed to main.

3. LEX-06 "Tribunal" (District 6 Justice, with District 1 for ratification)
   Task: GBl ledger integration, S16 and S02 ratification, P-D9-01 wage decree.
   Constraint: BLOCKED until the S16 and S02 motion texts and P-D9-01 wage values are confirmed by Felix.

4. RUN-05 "Chronos" (District 5 Telemetry, support from District 8)
   Task: Runtime and state persistence engine (Phase 2). Idempotent tick runner, versioned JSON store, tick log, live heartbeat.
   Constraint: the platform runs scheduled ticks, not a persistent process.

5. HUD-01 "Lumen" (District 6 Interface, content owner District 1)
   Task: Live HUD wiring (visa list to supervisor state) and dr-snail.poke.site pipeline.
   Constraint: BLOCKED on RUN-05 and SYNC-08.

6. CLN-03 "Tidy" (District 8 Update, audit by District 6)
   Task: Stray and backup file sanitation.
   Constraint: no deletion or archive without Felix's approval per file group.

## Priority
1. SYNC-08 and LEX-06 (verification) are the blockers.
2. RUN-05 is the next critical path.
3. HUD-01 follows RUN-05.
4. GOV-COMMS-01 design work can run in parallel.
5. CLN-03 runs in parallel, pending approval.

## Open items for Felix
- Approve branch phase-1-sync and PR (SYNC-08).
- Confirm S16 and S02 motion texts and P-D9-01 wage values (LEX-06).
- Confirm district-to-company mapping for the labor pool.
- Approve the stray file list (CLN-03).
- Decide whether GOV-COMMS-01 may ever send real mail or only drafts.

## Verification note
The Pointer Einbauen decision text was not found in the repository. This decree is the record of the order given in the chat.
