# T6 Tidy: Stray and Backup File Inventory
Date: Thursday, December 10, 2026. Branch: phase-1-sync. No files deleted or moved.

Note: c.diff, f.ts, out.bin, dash.html, dash2.html, dashboard.html (root), and gh.html were NOT found at the workspace root in this run. The PHASE0_AUDIT listed them. They may already be gone or may be elsewhere.

## Found
| Path | Size | Suggested action | Needs Felix approval |
|---|---|---|---|
| cc/.supervisor.orig.ts | 54,355 B | Archive. Likely a pre-KKH copy of supervisor.ts. | yes |
| cc/.backup_pre_kkh/ | directory | Archive. Old copies of index, supervisor, tests, parliament files. Contents not listed in this run. | yes |
| cc/push_files.json | 901,245 B | Review. Large payload file with no owner in the audit. Likely a leftover push payload. | yes |
| work/dashboard.html | 23,765 B | Review against cc/index.html. | yes |
| work/dashboard.orig.new.html | 60,499 B | Archive. Name suggests an earlier copy. | yes |
| work/server.orig.mjs | 20,883 B | Archive. Name suggests an earlier copy. | yes |
| cc/heartbeat_check.ts | 456 B | Keep. Local dry run, per audit. | no |

## Proposed next step
Felix approves per group: (a) archive .orig and .backup items, (b) review push_files.json and work/dashboard.html. Nothing is removed until approval.
