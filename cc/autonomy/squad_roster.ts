// Squad roster for design squads T1, T3, T4, T5, T6. Pure, deterministic. Pool: 200 citizens (CIT-001..CIT-200) and 500 WRK units (WRK-0001..WRK-0500).
// Each squad gets 40 citizens and 100 WRK units (140 members), disjoint and covering all 700. This is a proposed split, not confirmed by Felix.
// Live heartbeat squads (squad-alpha, squad-beta) are not affected by this file.
export const ROSTER_SQUADS = ["T1", "T3", "T4", "T5", "T6"] as const;
export const CITIZENS_PER_SQUAD = 40;
export const WRK_PER_SQUAD = 100;
export const CITIZEN_POOL = 200;
export const WRK_POOL = 500;

function pad(n: number, w: number): string { let s = String(n); while (s.length < w) s = "0" + s; return s; }

// Member ids for one squad by its index (0..4). Each index maps to a fixed, non-overlapping block.
export function membersFor(index: number): string[] {
  const cits: string[] = [];
  for (let i = 0; i < CITIZENS_PER_SQUAD; i++) cits.push("CIT-" + pad(index * CITIZENS_PER_SQUAD + i + 1, 3));
  const wrks: string[] = [];
  for (let i = 0; i < WRK_PER_SQUAD; i++) wrks.push("WRK-" + pad(index * WRK_PER_SQUAD + i + 1, 4));
  return cits.concat(wrks);
}

export function rosterMap(): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  ROSTER_SQUADS.forEach((name, i) => { out[name] = membersFor(i); });
  return out;
}
