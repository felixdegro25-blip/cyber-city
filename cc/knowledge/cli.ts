// Phase 5 agent interface. Each call takes the acting agent and enforces the write rules in store.ts.
// Usage (from js-exec): import { agentAdd, agentSearch } from "./cli.ts"
import { loadKb, saveKb, addEntry, search, type Category, type NewEntry, type Hit, KnowledgeError } from "./store.ts";

export const KB_PATH = "/workspace/user/cc/knowledge/kb.json";

export function agentAdd(agent: string, input: NewEntry, now: string = new Date().toISOString(), path: string = KB_PATH): string {
  const kb = loadKb(path);
  const next = addEntry(kb, agent, input, now);
  saveKb(path, next);
  return next.entries[next.entries.length - 1].id;
}

export function agentSearch(agent: string, query: string, opts: { category?: Category; tag?: string; limit?: number } = {}, path: string = KB_PATH): Hit[] {
  return search(loadKb(path), query, { reader: agent, memoryOwner: agent, category: opts.category, tag: opts.tag, limit: opts.limit ?? 10 });
}

export { KnowledgeError };
