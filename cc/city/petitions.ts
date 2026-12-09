// Citizen petitions. Citizens file petitions addressed to D1 Governance or to Felix. Pure state, returns new arrays.
import type { District } from "../supervisor.ts";

export type PetitionTarget = "D1_GOVERNANCE" | "FELIX";
export type PetitionStatus = "FILED" | "UNDER_REVIEW" | "ANSWERED";
export interface Petition { id: string; citizenId: string; district: District; target: PetitionTarget; subject: string; body: string; status: PetitionStatus; filedTick: number; }

export const PETITION_SUBJECT_MAX = 120;
export const PETITION_BODY_MAX = 2000;

export function filePetition(list: Petition[], p: Omit<Petition, "id" | "status">): Petition[] {
  if (p.subject.trim().length === 0 || p.subject.length > PETITION_SUBJECT_MAX) throw new Error("subject must be 1 to " + PETITION_SUBJECT_MAX + " characters");
  if (p.body.trim().length === 0 || p.body.length > PETITION_BODY_MAX) throw new Error("body must be 1 to " + PETITION_BODY_MAX + " characters");
  const id = "PET-" + String(list.length + 1).padStart(4, "0");
  return [...list, { ...p, id, status: "FILED" }];
}

export function advancePetition(list: Petition[], id: string, to: PetitionStatus): Petition[] {
  const cur = list.find((p) => p.id === id);
  if (!cur) throw new Error("unknown petition " + id);
  const order: PetitionStatus[] = ["FILED", "UNDER_REVIEW", "ANSWERED"];
  if (order.indexOf(to) <= order.indexOf(cur.status)) throw new Error("petition " + id + " cannot move from " + cur.status + " to " + to);
  return list.map((p) => (p.id === id ? { ...p, status: to } : p));
}

export function petitionsFor(list: Petition[], target: PetitionTarget): Petition[] {
  return list.filter((p) => p.target === target);
}
