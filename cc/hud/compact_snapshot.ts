// Compact HUD snapshot: only the fields hud/web/app.js reads, plus certificate counts and squad status. Pure, no I/O.
export interface CompactHud {
  generatedAt: string;
  tick: number;
  districts: { district: string; citizens: number; burnoutAlerts: number }[];
  workforce: { board: { id: string; employer: string; title: string; requiredTier: string; salary: number; openings: number }[]; summary: { open: number; employed: number; training: number; free: number } };
  d4Ledger: { integrity: boolean; mintDynamicsBalance: number; mintDynamicsWorkers: number };
  kkh: { inHospital: number };
  academy: { certified: number; trading: number; expired: number };
  board: { total: number; byStatus: Record<string, number> };
  squads: { name: string; members: number; claims: number }[];
}

export function compactHud(full: any, now: Date): CompactHud {
  const tasks: any[] = full.board?.tasks ?? [];
  const byStatus: Record<string, number> = {};
  for (const t of tasks) byStatus[t.status] = (byStatus[t.status] || 0) + 1;
  const certs = Object.values(full.academy?.certs ?? {}) as any[];
  const live = certs.filter((c) => c.expiresTick > full.tick);
  const squadsSpec: any[] = full.squads ?? [];
  const squads = squadsSpec.map((s) => ({
    name: s.name,
    members: (s.members ?? []).length,
    claims: tasks.filter((t) => t.squad === s.name && t.status !== "DONE").length,
  }));
  return {
    generatedAt: now.toISOString(),
    tick: full.tick,
    districts: full.districts ?? [],
    workforce: full.workforce ?? { board: [], summary: { open: 0, employed: 0, training: 0, free: 0 } },
    d4Ledger: full.d4Ledger ?? { integrity: false, mintDynamicsBalance: 0, mintDynamicsWorkers: 0 },
    kkh: full.kkh ?? { inHospital: 0 },
    academy: { certified: live.length, trading: live.filter((c) => c.category === "TRADING_MARKET").length, expired: certs.length - live.length },
    board: { total: tasks.length, byStatus },
    squads,
  };
}
