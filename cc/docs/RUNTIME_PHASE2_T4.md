# T4 Chronos: Phase 2 Runtime and State Persistence
Unit: RUN-05 "Chronos". Branch: phase-1-sync. Status: architecture laid down. No new runner code in this step.

## What already exists (verified by reading the files on phase-1-sync)
- cc/state/schema.ts: CityState v1 schema (agents, districts, projects, tasks, resources, events, permissions) with validateState. Pure, returns a list of problems.
- cc/state/store.ts: saveState (write temp file, then rename, refuses invalid state), loadState (validated), appendEvent (strictly increasing seq), applyTick (idempotent by tickId), runTickOnFile (load, apply once, save).
- cc/heartbeat.ts: runs one tick of cc/city/engine.ts and persists through readState/writeState. Throws on ledger imbalance. Uses a different state shape (roster, ledger, incidents, workforce) from cc/state/schema.ts. The two are NOT yet reconciled.
- cc/state/tests.ts exists. Not run in this step.

## Gap
Two state models coexist: the heartbeat city model and the schema v1 model. Phase 2 must choose one canonical store and map the other onto it.

## Proposed architecture
1. Canonical store: one versioned JSON file per city, written through saveState (atomic).
2. Tick identity: tickId = ISO hour bucket in Europe/Berlin (for example 2026-12-10T19:00). Re-running the same bucket is a no-op through applyTick.
3. Tick body: the existing city tick(state, hour) runs inside applyTick, so the ledger invariant is checked before save.
4. Tick log: appendEvent per tick (kind TICK, actor system) with a short summary. Bounded to the last N events.
5. Live heartbeat: the 15-minute trigger calls runTickOnFile. On ledger imbalance it throws and does not save, so the last good state stays on disk.
6. Scheduling note: the platform runs scheduled ticks, not a persistent process. Every run must read state, apply at most one tick, and write state back.

## Tests to add before wiring
- Determinism: same state and tickId give the same output.
- Idempotency: applying the same tickId twice applies once.
- Ledger balance across 96 ticks.
- Refusal: invalid state is never written.

## Open decisions for Felix
- Which state model is canonical: the heartbeat city model or schema v1.
- Heartbeat cadence: 15 minutes (code) or 30 minutes (pending note). See LEX06 draft.
- Retention for the tick log.
