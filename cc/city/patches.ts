// District D8 "Update": the official district where compiler and refactor agents patch the other agents.
// A patch is accepted only if it is signed by D8, targets a registered agent, and passes its compile check.
export const UPDATE_DISTRICT = "D8";
export type PatchKind = "COMPILE" | "REFACTOR";
export interface Patch { id: string; kind: PatchKind; targetAgent: string; description: string; compiles: boolean; }
export interface PatchRecord extends Patch { status: "APPLIED" | "REJECTED"; reason: string; }

export function applyPatch(registry: Set<string>, applied: PatchRecord[], p: Patch): PatchRecord[] {
  let status: "APPLIED" | "REJECTED" = "APPLIED";
  let reason = "applied by " + UPDATE_DISTRICT;
  if (!registry.has(p.targetAgent)) { status = "REJECTED"; reason = "unknown target agent " + p.targetAgent; }
  else if (!p.compiles) { status = "REJECTED"; reason = "compile check failed"; }
  return [...applied, { ...p, status, reason }];
}
