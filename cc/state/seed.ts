// Seed data for the five Squad 01 agents (Vance-01, Kora-02, Cipher-03, Torin-04, Nyx-05) and the seven districts, plus one project with tasks.
import { emptyState, type CityState } from "./schema.ts";
export function seedSquad(): CityState {
  const s = emptyState();
  s.districts = [
    { id: "D1", name: "Governance", capacity: 20 },
    { id: "D2", name: "Health", capacity: 30 },
    { id: "D3", name: "Campus", capacity: 40 },
    { id: "D4", name: "Industry", capacity: 40 },
    { id: "D5", name: "Leisure", capacity: 30 },
    { id: "D6", name: "Police", capacity: 20 },
    { id: "D7", name: "Military", capacity: 20 },
  ];
  s.agents = [
    { id: "vance-01", name: "Vance-01", role: "LEAD", district: "D1" },
    { id: "kora-02", name: "Kora-02", role: "VISITOR", district: "D1" },
    { id: "cipher-03", name: "Cipher-03", role: "PROBLEMER", district: "D6" },
    { id: "torin-04", name: "Torin-04", role: "DEV", district: "D4" },
    { id: "nyx-05", name: "Nyx-05", role: "DEV", district: "D4" },
  ];
  s.projects = [{ id: "P-PHASE1", title: "Phase 1 backend and state layer", status: "ACTIVE", owner: "vance-01" }];
  s.tasks = [
    { id: "T-SCHEMA", projectId: "P-PHASE1", status: "ASSIGNED", assignee: "torin-04" },
    { id: "T-STORE", projectId: "P-PHASE1", status: "QUEUED", assignee: null },
    { id: "T-TESTS", projectId: "P-PHASE1", status: "QUEUED", assignee: "nyx-05" },
  ];
  s.resources = [{ id: "R-CCC-TREASURY", kind: "CREDITS", amount: 1000, owner: "CITY" }];
  s.permissions = [
    { agentId: "vance-01", scope: "tasks:write", granted: true },
    { agentId: "kora-02", scope: "tasks:review", granted: true },
    { agentId: "cipher-03", scope: "tasks:fix", granted: true },
    { agentId: "torin-04", scope: "tasks:build", granted: true },
    { agentId: "nyx-05", scope: "tasks:build", granted: true },
  ];
  return s;
}
