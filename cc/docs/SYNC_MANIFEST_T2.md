# T2 Patchwerk: Sync Manifest (Phase 1)
Branch: phase-1-sync (from main, commit a52c483). Status: branch created. Files staged on this branch. PR NOT opened and NOT merged. Felix approval is required before the PR.

## Files on this branch from this run
- cc/comms/comms_center.ts (T1, new)
- cc/docs/CLEANUP_INVENTORY_T6.md (T6, new, no deletions)
- cc/docs/LEX06_DRAFT_D9_WORKFORCE.md (T3, new, draft, not ratified)
- cc/docs/RUNTIME_PHASE2_T4.md (T4, new, architecture only)
- cc/docs/SYNC_MANIFEST_T2.md (this file)

## Sync targets still to do (need a decision on push scope)
- cc/supervisor.ts (cc/ is canonical). The repo copy on main is an older version. Sync of the full file is NOT done here. It is 55 KB and differs from the repo copy by MD5.
- cc/index.html (cc/ is canonical). The repo copy on main is a different version. Not synced here.
- Root supervisor.ts and index.html already point to cc/ on main.

## Check to run before PR
- Confirm cc/tests.ts and cc/city/tests.ts still pass after any sync.
- Confirm no file on the branch is a stale copy of another.

## Approval gates
- Opening the PR: Felix approval.
- Merging: Felix approval.
- Syncing supervisor.ts and index.html over the repo copies: Felix approval (the audit requires it).
