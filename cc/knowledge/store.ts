// Phase 5 knowledge base: persistent, append-only entries for technical specs, district logs, bug patterns, research findings and agent memory.
// Writes are permission-checked per agent and category. Reads are open to every known agent. Atomic save (temp file, then rename).
import { writeFileSync, readFileSync, existsSync, renameSync } from "fs";

export const AGENTS = ["vance-01", "kora-02", "cipher-03", "torin-04", "nyx-05"] as const;
export type AgentId = typeof AGENTS[number];
export const CATEGORIES = ["spec", "district_log", "bug_pattern", "research", "memory"] as const;
export type Category = typeof CATEGORIES[number];

// Who may write each category. Memory is special: an agent may only write its own memory.
export const WRITE_RULES: Record<Category, readonly AgentId[] | "self"> = {
  spec: ["vance-01", "torin-04", "nyx-05"],
  district_log: ["vance-01"],
  bug_pattern: ["vance-01", "kora-02", "cipher-03"],
  research: ["vance-01", "kora-02", "cipher-03", "torin-04", "nyx-05"],
  memory: "self",
};

export interface Entry {
  id: string;            // stable, sequential: "KB-0001"
  category: Category;
  title: string;
  body: string;
  author: AgentId;
  tags: string[];
  createdAt: string;     // ISO 8601
  supersedes: string | null; // id of an earlier entry this one replaces (entries are never deleted)
}

export interface KnowledgeBase {
  version: 1;
  entries: Entry[];
}

export class KnowledgeError extends Error {}

export function isAgent(x: string): x is AgentId {
  return (AGENTS as readonly string[]).indexOf(x) !== -1;
}

export function isCategory(x: string): x is Category {
  return (CATEGORIES as readonly string[]).indexOf(x) !== -1;
}

export function canWrite(author: string, category: Category, memoryOwner?: string): boolean {
  if (!isAgent(author)) return false;
  const rule = WRITE_RULES[category];
  if (rule === "self") return memoryOwner === author;
  return rule.indexOf(author) !== -1;
}

export function emptyKb(): KnowledgeBase {
  return { version: 1, entries: [] };
}

export function validateKb(kb: any): string[] {
  const problems: string[] = [];
  if (!kb || kb.version !== 1 || !Array.isArray(kb.entries)) return ["not a version 1 knowledge base"];
  const seen = new Set<string>();
  kb.entries.forEach((e: any, i: number) => {
    if (typeof e.id !== "string" || !/^KB-\d{4,}$/.test(e.id)) problems.push("entry " + i + ": bad id");
    if (seen.has(e.id)) problems.push("duplicate id " + e.id);
    seen.add(e.id);
    if (!isCategory(e.category)) problems.push(e.id + ": unknown category");
    if (!isAgent(e.author)) problems.push(e.id + ": unknown author");
    if (typeof e.title !== "string" || !e.title.trim()) problems.push(e.id + ": empty title");
    if (typeof e.body !== "string") problems.push(e.id + ": body not text");
    if (!Array.isArray(e.tags)) problems.push(e.id + ": tags not an array");
    if (typeof e.createdAt !== "string" || isNaN(Date.parse(e.createdAt))) problems.push(e.id + ": bad createdAt");
    if (e.supersedes !== null && typeof e.supersedes !== "string") problems.push(e.id + ": bad supersedes");
  });
  kb.entries.forEach((e: any) => {
    if (e.supersedes && !seen.has(e.supersedes)) problems.push(e.id + ": supersedes unknown " + e.supersedes);
  });
  return problems;
}

export function loadKb(path: string): KnowledgeBase {
  if (!existsSync(path)) return emptyKb();
  let parsed: any;
  try { parsed = JSON.parse(readFileSync(path, "utf8")); } catch (e) { throw new KnowledgeError("knowledge file is not valid JSON: " + path); }
  const problems = validateKb(parsed);
  if (problems.length) throw new KnowledgeError("knowledge file failed validation: " + problems.join("; "));
  return parsed as KnowledgeBase;
}

export function saveKb(path: string, kb: KnowledgeBase): void {
  const problems = validateKb(kb);
  if (problems.length) throw new KnowledgeError("refusing to save invalid knowledge base: " + problems.join("; "));
  const tmp = path + ".tmp";
  writeFileSync(tmp, JSON.stringify(kb, null, 2));
  renameSync(tmp, path);
}

export interface NewEntry {
  category: Category;
  title: string;
  body: string;
  tags?: string[];
  supersedes?: string;
  memoryOwner?: string;
}

// Pure: returns a new knowledge base with the entry appended. Throws KnowledgeError on any rule violation.
export function addEntry(kb: KnowledgeBase, author: string, input: NewEntry, now: string): KnowledgeBase {
  if (!isAgent(author)) throw new KnowledgeError("unknown agent " + author);
  if (!isCategory(input.category)) throw new KnowledgeError("unknown category " + input.category);
  if (!canWrite(author, input.category, input.memoryOwner)) throw new KnowledgeError(author + " may not write category " + input.category);
  if (!input.title || !input.title.trim()) throw new KnowledgeError("title is required");
  if (!input.body || !input.body.trim()) throw new KnowledgeError("body is required");
  if (input.supersedes && !kb.entries.some((e) => e.id === input.supersedes)) throw new KnowledgeError("supersedes unknown " + input.supersedes);
  const n = kb.entries.length ? Math.max(...kb.entries.map((e) => parseInt(e.id.slice(3), 10))) + 1 : 1;
  const entry: Entry = {
    id: "KB-" + String(n).padStart(4, "0"),
    category: input.category,
    title: input.title.trim(),
    body: input.body,
    author: author as AgentId,
    tags: (input.tags || []).map((t) => t.toLowerCase()),
    createdAt: now,
    supersedes: input.supersedes || null,
  };
  return { version: 1, entries: [...kb.entries, entry] };
}

// Memory entries are private: only the owner (and nobody else) may read them through search.
export function visibleTo(reader: string, e: Entry, memoryOwner?: string): boolean {
  if (e.category !== "memory") return true;
  return e.author === reader && (memoryOwner === undefined || memoryOwner === reader);
}

// Entries that have been superseded by a later entry are excluded unless includeSuperseded is set.
export function currentIds(kb: KnowledgeBase): Set<string> {
  const replaced = new Set<string>();
  kb.entries.forEach((e) => { if (e.supersedes) replaced.add(e.supersedes); });
  return new Set(kb.entries.filter((e) => !replaced.has(e.id)).map((e) => e.id));
}

function terms(s: string): string[] {
  return s.toLowerCase().split(/[^a-z0-9äöüß]+/).filter((t) => t.length > 1);
}

export interface SearchOpts {
  reader: string;
  category?: Category;
  tag?: string;
  memoryOwner?: string;
  includeSuperseded?: boolean;
  limit?: number;
}

export interface Hit { entry: Entry; score: number; }

// Keyword search: score = term hits in title (x3), tags (x2) and body (x1). Deterministic: ties break by id.
export function search(kb: KnowledgeBase, query: string, opts: SearchOpts): Hit[] {
  if (!isAgent(opts.reader)) throw new KnowledgeError("unknown reader " + opts.reader);
  const qs = terms(query);
  const current = opts.includeSuperseded ? null : currentIds(kb);
  const hits: Hit[] = [];
  for (const e of kb.entries) {
    if (current && !current.has(e.id)) continue;
    if (!visibleTo(opts.reader, e, opts.memoryOwner)) continue;
    if (opts.category && e.category !== opts.category) continue;
    if (opts.tag && e.tags.indexOf(opts.tag.toLowerCase()) === -1) continue;
    const title = terms(e.title), tags = e.tags, body = terms(e.body);
    let score = 0;
    for (const q of qs) {
      score += 3 * title.filter((t) => t === q).length;
      score += 2 * tags.filter((t) => t === q).length;
      score += body.filter((t) => t === q).length;
    }
    if (qs.length === 0 || score > 0) hits.push({ entry: e, score });
  }
  hits.sort((a, b) => b.score - a.score || (a.entry.id < b.entry.id ? -1 : 1));
  return opts.limit ? hits.slice(0, opts.limit) : hits;
}
