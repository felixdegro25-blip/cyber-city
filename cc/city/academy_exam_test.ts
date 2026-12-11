// Tests for the Academy qualification gate. Run: js-exec /workspace/user/cc/city/academy_exam_test.ts
import { emptyAcademy, takeExam, isCertified, gateAssignment, dueForRecert, examScore, EXAM_PASS_SCORE, CERT_VALID_TICKS } from "./academy_exam.ts";
const results: string[] = []; let failed = 0;
function check(name: string, fn: () => void) { try { fn(); results.push("PASS " + name); } catch (e) { failed++; results.push("FAIL " + name + ": " + (e instanceof Error ? e.message : String(e))); } }
function eq<T>(a: T, b: T, m: string) { if (a !== b) throw new Error(m + " expected " + String(b) + " got " + String(a)); }
check("uncertified worker is routed to exam, not assigned", () => { const g = gateAssignment(emptyAcademy(), "CIT-001", "BUDGET", 0); eq(g.allowed, false, "allowed"); eq(g.route, "EXAM", "route"); });
check("passing exam issues certification", () => { const st = takeExam(emptyAcademy(), "CIT-001", "BUDGET", 5, EXAM_PASS_SCORE); eq(isCertified(st, "CIT-001", "BUDGET", 5), true, "certified"); });
check("failing exam issues nothing but is logged", () => { const st = takeExam(emptyAcademy(), "CIT-001", "BUDGET", 5, EXAM_PASS_SCORE - 1); eq(isCertified(st, "CIT-001", "BUDGET", 5), false, "certified"); eq(st.exams.length, 1, "logged"); eq(st.exams[0].passed, false, "passed flag"); });
check("certification expires and needs re-examination", () => { const st = takeExam(emptyAcademy(), "CIT-001", "BUDGET", 0, 100); eq(isCertified(st, "CIT-001", "BUDGET", CERT_VALID_TICKS - 1), true, "still valid"); eq(isCertified(st, "CIT-001", "BUDGET", CERT_VALID_TICKS), false, "expired"); });
check("certification is per category", () => { const st = takeExam(emptyAcademy(), "CIT-001", "BUDGET", 0, 100); eq(isCertified(st, "CIT-001", "AUDIT", 1), false, "other category"); });
check("certified worker is assigned directly", () => { const st = takeExam(emptyAcademy(), "CIT-001", "BUDGET", 0, 100); const g = gateAssignment(st, "CIT-001", "BUDGET", 1); eq(g.route, "ASSIGN", "route"); eq(g.allowed, true, "allowed"); });
check("expiring license appears in the recertification list", () => { const st = takeExam(emptyAcademy(), "CIT-001", "BUDGET", 0, 100); eq(dueForRecert(st, CERT_VALID_TICKS - 4).length, 1, "due"); eq(dueForRecert(st, 1).length, 0, "not yet due"); });
check("exam score is deterministic and in range", () => { const a = examScore("CIT-001", "BUDGET", 1); eq(a, examScore("CIT-001", "BUDGET", 1), "deterministic"); if (a < 0 || a > 100) throw new Error("range " + a); });
check("input state is not mutated", () => { const st = emptyAcademy(); takeExam(st, "CIT-001", "BUDGET", 0, 100); eq(Object.keys(st.certs).length, 0, "mutated"); });
results.forEach((r) => console.log(r));
console.log(failed === 0 ? "ACADEMY EXAM TESTS PASSED (" + results.length + ")" : "ACADEMY EXAM TESTS FAILED: " + failed);
if (failed > 0) throw new Error("academy exam tests failed: " + failed);
