// APEX-00 fast-track qualification. SIMULATED: scores are deterministic from the candidate id, not measured competence.
// Rule: each of 3 modules must reach 70 points. Failing candidates return to regular school.
// Same FNV-1a hash as supervisor.ts (kept local; that function is not exported).
function stableHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h;
}

export const QUAL_MODULES = ["System-Architektur", "Code-Sicherheit", "Aufgabenausführung"] as const;
export const QUAL_PASS = 70;
export interface QualModuleResult { module: string; score: number; passed: boolean; }
export interface QualResult { citizenId: string; modules: QualModuleResult[]; passed: boolean; mode: "SIMULATED"; }

export function qualScore(citizenId: string, module: string): number {
  return 40 + (stableHash(citizenId + "|qual|" + module) % 61); // 40..100
}

export function runQualification(citizenId: string): QualResult {
  const modules = QUAL_MODULES.map((m) => {
    const score = qualScore(citizenId, m);
    return { module: m, score, passed: score >= QUAL_PASS };
  });
  return { citizenId, modules, passed: modules.every((m) => m.passed), mode: "SIMULATED" };
}
