// Teacher certification record for the city. Pure: builds and validates the record; the caller saves it.
// A teacher is certified only when the record holds a passing result for every module.
import { buildTeacherRoster, runTeacherExams, runReExam, EXAM_MODULES, type ReExamResult, type TeacherExamResult } from "../supervisor.ts";

export interface CertRecord { teacherId: string; certified: boolean; attempts: number; source: "AUDIT" | "REEXAM"; modules: { module: string; score: number; passed: boolean }[]; }
export interface CertLedger { total: number; certified: number; uncertified: string[]; records: CertRecord[]; }

// Builds the full record: audit results first, then a re-exam for every teacher who failed the audit.
export function buildCertLedger(): CertLedger {
  const audit = runTeacherExams();
  const records: CertRecord[] = audit.results.map((r: TeacherExamResult) => ({
    teacherId: r.teacherId, certified: r.certified, attempts: 1, source: "AUDIT" as const,
    modules: r.modules.map((m) => ({ module: m.module, score: m.score, passed: m.passed })),
  }));
  for (let i = 0; i < records.length; i++) {
    if (records[i].certified) continue;
    const re: ReExamResult = runReExam(records[i].teacherId);
    records[i] = {
      teacherId: re.teacherId, certified: re.certified, attempts: re.attempts, source: "REEXAM",
      modules: re.modules.map((m) => ({ module: m.module, score: m.score, passed: m.passed })),
    };
  }
  const uncertified = records.filter((r) => !r.certified).map((r) => r.teacherId);
  return { total: records.length, certified: records.length - uncertified.length, uncertified, records };
}

// Validates a record against the roster: every teacher once, a certified record must have all modules passed.
export function validateCertLedger(l: CertLedger, roster = buildTeacherRoster()): string[] {
  const errs: string[] = [];
  const ids = new Set(roster.map((t) => t.id));
  const seen = new Set<string>();
  for (const r of l.records) {
    if (!ids.has(r.teacherId)) errs.push("unknown teacher " + r.teacherId);
    if (seen.has(r.teacherId)) errs.push("duplicate record " + r.teacherId);
    seen.add(r.teacherId);
    const allPassed = r.modules.length === EXAM_MODULES.length && r.modules.every((m) => m.passed);
    if (r.certified && !allPassed) errs.push(r.teacherId + " certified without passing every module");
    if (!r.certified && allPassed) errs.push(r.teacherId + " uncertified despite passing every module");
  }
  if (seen.size !== roster.length) errs.push("record covers " + seen.size + " of " + roster.length + " teachers");
  return errs;
}
