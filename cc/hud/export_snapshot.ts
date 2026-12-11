// DISABLED (clearance Dec 11 2026): legacy Phase 1 exporter. It wrote hud/live.json non-atomically in the old shape and
// overwrote the heartbeat snapshot. hud/live.json is now written only by hud/publish_live.ts (atomic, validated).
// This file intentionally performs no I/O. Do not re-enable.
console.log("export_snapshot disabled: hud/live.json is published by the heartbeat via hud/publish_live.ts");
