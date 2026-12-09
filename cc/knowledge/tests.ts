// Phase 5 knowledge base tests: consistency, permissions, persistence, search. Run: js-exec /workspace/user/cc/knowledge/tests.ts
import { existsSync, unlinkSync, mkdirSync, writeFileSync } from "fs";
import { emptyKb, addEntry, validateKb, loadKb, saveKb, search, canWrite, KnowledgeError, currentIds, visibleTo, type KnowledgeBase } from "./store.ts";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) pass++; else fail++;
  console.log((cond ? "PASS " : "FAIL ") + name + (!cond && detail ? " :: " + detail : ""));
}
function throws(fn: () => any): boolean {
  try { fn(); return false; } catch (e) { return e instanceof KnowledgeError; }
}
const NOW = "2026-12-09T15:00:00.000Z";
const TMP = "/tmp/cc_kb_tests";
mkdirSync(TMP, { recursive: true });
const P = TMP + "/kb.json";
if (existsSync(P)) unlinkSync(P);

// ---- permissions
check("lead may write spec", canWrite("vance-01", "spec"));
check("dev may write spec", canWrite("torin-04", "spec"));
check("visitor may not write spec", !canWrite("kora-02", "spec"));
check("only lead writes district_log", canWrite("vance-01", "district_log") && !canWrite("nyx-05", "district_log") && !canWrite("cipher-03", "district_log"));
check("cipher and kora may write bug_pattern", canWrite("cipher-03", "bug_pattern") && canWrite("kora-02", "bug_pattern"));
check("dev may not write bug_pattern", !canWrite("torin-04", "bug_pattern"));
check("all agents may write research", ["vance-01", "kora-02", "cipher-03", "torin-04", "nyx-05"].every((a) => canWrite(a, "research")));
check("memory only by its owner", canWrite("nyx-05", "memory", "nyx-05") && !canWrite("nyx-05", "memory", "torin-04"));
check("unknown agent cannot write", !canWrite("mallory", "research"));

let kb: KnowledgeBase = emptyKb();
kb = addEntry(kb, "vance-01", { category: "spec", title: "Heartbeat tick contract", body: "Each tick is idempotent by tickId. Retries are safe.", tags: ["heartbeat", "contract"] }, NOW);
kb = addEntry(kb, "cipher-03", { category: "bug_pattern", title: "Null district id crash", body: "Telemetry bridge crashed on null district id. Guard before lookup.", tags: ["telemetry", "null"] }, NOW);
check("visitor cannot write spec", throws(() => addEntry(kb, "kora-02", { category: "spec", title: "x", body: "y" }, NOW)));
check("dev cannot write bug_pattern", throws(() => addEntry(kb, "torin-04", { category: "bug_pattern", title: "x", body: "y" }, NOW)));
check("dev cannot write district_log", throws(() => addEntry(kb, "nyx-05", { category: "district_log", title: "x", body: "y" }, NOW)));
check("unknown agent rejected", throws(() => addEntry(kb, "mallory", { category: "research", title: "x", body: "y" }, NOW)));
check("empty title rejected", throws(() => addEntry(kb, "vance-01", { category: "spec", title: "  ", body: "y" }, NOW)));
check("empty body rejected", throws(() => addEntry(kb, "vance-01", { category: "spec", title: "t", body: "" }, NOW)));
check("memory written for another agent rejected", throws(() => addEntry(kb, "nyx-05", { category: "memory", title: "t", body: "b", memoryOwner: "torin-04" }, NOW)));
check("unknown category rejected", throws(() => addEntry(kb, "vance-01", { category: "gossip" as any, title: "t", body: "b" }, NOW)));

// ---- consistency
check("ids are sequential", kb.entries[0].id === "KB-0001" && kb.entries[1].id === "KB-0002");
check("tags are lowercased", kb.entries[0].tags.indexOf("heartbeat") !== -1);
check("validate: clean kb has no problems", validateKb(kb).length === 0, validateKb(kb).join("; "));
check("validate: rejects a duplicate id", validateKb({ version: 1, entries: [kb.entries[0], kb.entries[0]] }).some((p) => p.indexOf("duplicate") !== -1));
check("validate: rejects unknown supersedes", validateKb({ version: 1, entries: [{ ...kb.entries[0], id: "KB-0009", supersedes: "KB-0404" }] }).some((p) => p.indexOf("supersedes unknown") !== -1));
check("validate: rejects bad category", validateKb({ version: 1, entries: [{ ...kb.entries[0], category: "gossip" }] }).length > 0);
check("validate: rejects wrong version", validateKb({ version: 2, entries: [] }).length > 0);
check("addEntry does not mutate its input", (() => { const before = kb.entries.length; addEntry(kb, "vance-01", { category: "research", title: "t", body: "b" }, NOW); return kb.entries.length === before; })());

// ---- supersession and append-only
kb = addEntry(kb, "vance-01", { category: "spec", title: "Heartbeat tick contract v2", body: "Tick is idempotent by tickId, with a 15 minute cadence.", tags: ["heartbeat"], supersedes: "KB-0001" }, NOW);
const cur = currentIds(kb);
check("superseded entry is hidden from current set", !cur.has("KB-0001") && cur.has("KB-0003"));
check("superseding an unknown id is rejected", throws(() => addEntry(kb, "vance-01", { category: "spec", title: "t", body: "b", supersedes: "KB-0999" }, NOW)));
check("entries are never removed", kb.entries.length === 3);

// ---- memory privacy
kb = addEntry(kb, "nyx-05", { category: "memory", title: "Nyx scratch", body: "Remember the visa TTL quirk on the API bridge.", memoryOwner: "nyx-05" }, NOW);
check("owner can see own memory", visibleTo("nyx-05", kb.entries[kb.entries.length - 1], "nyx-05"));
check("other agent cannot see memory", !visibleTo("torin-04", kb.entries[kb.entries.length - 1], "nyx-05"));
check("search hides memory from others", search(kb, "visa TTL", { reader: "torin-04" }).length === 0);
check("search shows memory to owner", search(kb, "visa TTL", { reader: "nyx-05", memoryOwner: "nyx-05" }).length === 1);

// ---- search
const hit = search(kb, "null district", { reader: "cipher-03" });
check("search finds bug pattern", hit.length > 0 && hit[0].entry.id === "KB-0002", JSON.stringify(hit.map((h) => h.entry.id)));
check("search ranks title above body", (() => {
  const k = addEntry(kb, "cipher-03", { category: "research", title: "Heartbeat retry research", body: "General notes." }, NOW);
  const r = search(k, "heartbeat", { reader: "vance-01" });
  return r.length >= 2 && r[0].score >= r[1].score;
})());
check("search filters by category", search(kb, "heartbeat", { reader: "vance-01", category: "bug_pattern" }).length === 0);
check("search filters by tag", search(kb, "heartbeat", { reader: "vance-01", tag: "contract" }).every((h) => h.entry.tags.indexOf("contract") !== -1));
check("superseded hidden by default", search(kb, "tick contract", { reader: "vance-01" }).every((h) => h.entry.id !== "KB-0001"));
check("superseded shown when asked", search(kb, "tick contract", { reader: "vance-01", includeSuperseded: true }).some((h) => h.entry.id === "KB-0001"));
check("search respects limit", search(kb, "heartbeat", { reader: "vance-01", limit: 1 }).length === 1);
check("search is deterministic", JSON.stringify(search(kb, "heartbeat", { reader: "vance-01" }).map((h) => h.entry.id)) === JSON.stringify(search(kb, "heartbeat", { reader: "vance-01" }).map((h) => h.entry.id)));
check("unknown reader rejected", throws(() => search(kb, "x", { reader: "mallory" })));
check("empty query returns all visible current entries", search(kb, "", { reader: "vance-01" }).length === [...currentIds(kb)].filter((id) => id !== "KB-0004").length);

// ---- persistence
saveKb(P, kb);
const back = loadKb(P);
check("persistence round trip keeps all entries", back.entries.length === kb.entries.length);
check("persistence keeps authors and supersession", back.entries[2].supersedes === "KB-0001" && back.entries[1].author === "cipher-03");
check("save leaves no temp file behind", !existsSync(P + ".tmp"));
check("missing file loads as empty kb", loadKb(TMP + "/none.json").entries.length === 0);
check("save refuses an invalid kb", throws(() => saveKb(TMP + "/bad.json", { version: 1, entries: [{ ...kb.entries[0], category: "gossip" } as any] })));
check("save did not create file for invalid kb", !existsSync(TMP + "/bad.json"));
writeFileSync(TMP + "/corrupt.json", "{not json");
check("corrupt file is rejected on load", throws(() => loadKb(TMP + "/corrupt.json")));

console.log("knowledge: " + pass + " passed, " + fail + " failed");
