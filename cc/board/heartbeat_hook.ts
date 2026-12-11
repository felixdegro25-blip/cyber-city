// Heartbeat hook for the Bulletin Board. Pure: given the board and the squad roster, claims routine OPEN tasks whose dependencies are DONE, one per squad per tick.
import { claim, complete, start, submitReview, type BoardState, type BoardTask } from "./bulletin_board.ts";

export interface Squad { name: string; members: string[]; }

// Routine tasks only. A squad starts and submits its claimed task on later ticks, and a reviewer from outside the squad completes it.
export function boardTick(s: BoardState, squads: Squad[], tick: number): BoardState {
  let st: BoardState = { ...s, tick };
  for (const sq of squads) {
    const busy = st.tasks.some((t) => t.squad === sq.name && t.status !== "DONE" && t.status !== "BLOCKED");
    if (busy) continue;
    const next = st.tasks.find((t: BoardTask) => t.status === "OPEN" && t.scope === "ROUTINE" && t.dependsOn.every((d) => st.tasks.find((x) => x.id === d)?.status === "DONE"));
    if (!next) continue;
    st = claim(st, next.id, sq.name, sq.members);
  }
  // Progress the tasks already claimed: CLAIMED -> IN_PROGRESS -> REVIEW -> DONE (reviewer is any other squad member).
  for (const t of st.tasks) {
    if (t.scope !== "ROUTINE") continue;
    if (t.status === "CLAIMED") st = start(st, t.id, t.claimedBy[0]);
    else if (t.status === "IN_PROGRESS") st = submitReview(st, t.id, t.claimedBy[0]);
    else if (t.status === "REVIEW") {
      const reviewer = st.tasks.flatMap((x) => x.claimedBy).find((m) => t.claimedBy.indexOf(m) === -1) ?? "APEX-00";
      st = complete(st, t.id, reviewer);
    }
  }
  return st;
}
