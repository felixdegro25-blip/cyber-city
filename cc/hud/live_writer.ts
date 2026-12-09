// Pure helper that serialises the live HUD snapshot. The heartbeat calls buildLiveHud, then this, and writes the result through its own runtime store.
import { buildLiveHud, type LiveHud } from "./export_live.ts";
export function serialiseLiveHud(state: any, now: Date): string {
  const snap: LiveHud = buildLiveHud(state, now);
  return JSON.stringify(snap, null, 2);
}
