// Internal error monitor (Sentry-style, native). Pure: captures errors as normalised incidents with a stable fingerprint,
// groups repeats, and classifies them for self-heal. No network, no I/O. The heartbeat owns persistence.
export const MONITOR_VERSION = 1;
export const MAX_EVENTS = 200;
export interface Frame { fn: string; file: string; line: number; }
export interface ErrorEvent { fingerprint: string; message: string; name: string; frames: Frame[]; tick: number; module: string; count: number; }
export interface MonitorState { version: number; groups: Record<string, ErrorEvent>; order: string[]; total: number; }

export function emptyMonitor(): MonitorState { return { version: MONITOR_VERSION, groups: {}, order: [], total: 0 }; }

// Parses a V8/QuickJS style stack string into frames. Unknown lines are skipped, never thrown.
export function parseStack(stack: string | undefined): Frame[] {
  if (!stack) return [];
  const frames: Frame[] = [];
  for (const raw of stack.split("\n")) {
    const m = raw.match(/^\s*at\s+(?:(.+?)\s+\()?(.+?):(\d+)(?::\d+)?\)?\s*$/);
    if (!m) continue;
    frames.push({ fn: m[1] || "<anonymous>", file: m[2], line: Number(m[3]) });
  }
  return frames.slice(0, 20);
}

// FNV-1a over the error name, message with digits stripped, and the top three frames. Same bug, same fingerprint.
export function fingerprint(name: string, message: string, frames: Frame[]): string {
  const top = frames.slice(0, 3).map((f) => f.fn + "@" + f.file).join("|");
  const s = name + "|" + message.replace(/\d+/g, "#") + "|" + top;
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(16).padStart(8, "0");
}

// Captures an error. Repeats of the same fingerprint increment count instead of adding a new group.
export function capture(state: MonitorState, err: unknown, ctx: { tick: number; module: string }): { state: MonitorState; event: ErrorEvent } {
  const e = err instanceof Error ? err : new Error(String(err));
  const frames = parseStack(e.stack);
  const fp = fingerprint(e.name || "Error", e.message || "", frames);
  const prev = state.groups[fp];
  const event: ErrorEvent = prev
    ? { ...prev, count: prev.count + 1, tick: ctx.tick }
    : { fingerprint: fp, message: (e.message || "").slice(0, 300), name: e.name || "Error", frames, tick: ctx.tick, module: ctx.module, count: 1 };
  const order = prev ? state.order : state.order.concat([fp]).slice(-MAX_EVENTS);
  const groups = { ...state.groups, [fp]: event };
  for (const k of Object.keys(groups)) if (order.indexOf(k) === -1) delete groups[k];
  return { state: { version: MONITOR_VERSION, groups, order, total: state.total + 1 }, event };
}

// Crash analysis: which module produces the most errors, and which groups are recurring. Feeds self-heal priorities.
export function analyse(state: MonitorState): { topModules: { module: string; count: number }[]; recurring: string[] } {
  const byModule: Record<string, number> = {};
  for (const g of Object.values(state.groups)) byModule[g.module] = (byModule[g.module] || 0) + g.count;
  const topModules = Object.keys(byModule).map((m) => ({ module: m, count: byModule[m] })).sort((a, b) => b.count - a.count || (a.module < b.module ? -1 : 1)).slice(0, 5);
  const recurring = Object.values(state.groups).filter((g) => g.count >= 3).map((g) => g.fingerprint);
  return { topModules, recurring };
}
