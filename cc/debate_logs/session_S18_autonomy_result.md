# Session S18 (5-min, GO by Felix): autonomy, specializations, catalog wiring

Status as of Friday, December 11, 2026.

- Specializations: heartbeat.ts SPECIALIZATIONS now maps the 22 categories onto squad-alpha (6 AUTONOMOUS categories) and squad-beta (8 AUTONOMOUS categories). APEX-locked categories are never auto-assigned and are omitted by design.
- Open gap: T1, T3, T4, T5, T6 are not live squads. The codebase has no member roster for them. Adding them needs member IDs from Felix.
- Catalog: tasks/generate_seed.ts merges the base seed and tasks/catalogs/*.json through catalog_loader and regenerates board/seed_data.ts (76 tasks, 0 errors).
- Simulated six ticks (local, same modules as the heartbeat): OPEN went 52 to 9; DONE reached 29 by tick 6.
- Live tick: not run from bash. Trigger e0741afa-431b-4bc8-89c1-ff77d8608d27 is an active cron (every 30 min). Confirm live progress on the next scheduled run.
