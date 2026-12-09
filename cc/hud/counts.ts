// Pure queue helper for the HUD. No I/O and no side effects on import.
export function countByStatus(items: { status: string }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const i of items) out[i.status] = (out[i.status] ?? 0) + 1;
  return out;
}
