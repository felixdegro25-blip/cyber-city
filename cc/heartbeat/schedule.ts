// Tick cadence. The heartbeat runs on fixed 15 minute slots (UTC). A slot is identified by its start time, so
// the same slot is never ticked twice, even across restarts. Pure functions only.
export const SLOT_MS = 15 * 60 * 1000;

// The slot start that contains `now`.
export function slotStart(now: number): number {
  return Math.floor(now / SLOT_MS) * SLOT_MS;
}

// Stable tick id for a slot. Replaying the same slot is a no-op in the integration loop.
export function slotTickId(slot: number): string {
  return "hb-" + new Date(slot).toISOString();
}

// Whether a run at `now` should tick: true only if the current slot has not been ticked yet.
export function shouldRun(now: number, lastSlot: number | null): boolean {
  if (lastSlot === null) return true;
  return slotStart(now) > lastSlot;
}

// Milliseconds until the next slot boundary, for a sleep loop.
export function msUntilNextSlot(now: number): number {
  return slotStart(now) + SLOT_MS - now;
}
