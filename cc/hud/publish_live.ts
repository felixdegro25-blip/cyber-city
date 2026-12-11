// Atomic publisher: validates the compact snapshot and writes hud/live.json via temp file + rename. Returns bytes written.
import { writeFileSync, renameSync, statSync } from "fs";
import { join } from "path";
export const LIVE_MAX_BYTES = 25000;
export function publishLive(json: string, dir: string): { ok: boolean; bytes: number; reason: string } {
  const parsed = JSON.parse(json);
  if (typeof parsed.tick !== "number" || !parsed.d4Ledger || !parsed.workforce) return { ok: false, bytes: 0, reason: "snapshot shape invalid" };
  const bytes = Buffer.byteLength(json, "utf8");
  if (bytes > LIVE_MAX_BYTES) return { ok: false, bytes, reason: "snapshot over " + LIVE_MAX_BYTES + " bytes" };
  const target = join(dir, "live.json");
  const tmp = target + ".tmp";
  writeFileSync(tmp, json, "utf8");
  renameSync(tmp, target);
  return { ok: true, bytes: statSync(target).size, reason: "written" };
}
