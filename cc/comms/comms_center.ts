// D1 Mailing & Calendar Center (unit GOV-COMMS-01 "Herold"). Draft, pure functions, no I/O.
// Outbound mail never leaves the city without a Governance approval step (D1), and calendar slots are checked for conflicts.

export type MailStatus = "DRAFT" | "PENDING_GOV" | "APPROVED" | "REJECTED" | "SENT";

export interface MailItem {
  id: string;
  from: string;          // sender id (agent, district, or "apex-00")
  to: string;            // recipient id (citizen, district, or "felix")
  subject: string;
  body: string;
  direction: "INBOUND" | "OUTBOUND";
  status: MailStatus;
  createdAt: string;     // ISO 8601
  decidedBy: string | null;
}

export interface CalendarSlot {
  id: string;
  owner: string;
  title: string;
  startsAt: string;      // ISO 8601
  endsAt: string;        // ISO 8601
}

export interface CommsState {
  mail: MailItem[];
  calendar: CalendarSlot[];
}

export const GOVERNANCE_APPROVER = "governance"; // District 1

const MAIL_TRANSITIONS: Record<MailStatus, MailStatus[]> = {
  DRAFT: ["PENDING_GOV"],
  PENDING_GOV: ["APPROVED", "REJECTED"],
  APPROVED: ["SENT"],
  REJECTED: [],
  SENT: [],
};

export function canMailTransition(from: MailStatus, to: MailStatus): boolean {
  return MAIL_TRANSITIONS[from].indexOf(to) !== -1;
}

export function emptyCommsState(): CommsState {
  return { mail: [], calendar: [] };
}

// Inbound mail is recorded as-is. It goes straight to the inbox with no approval step.
export function receiveMail(s: CommsState, item: Omit<MailItem, "status" | "direction" | "decidedBy">): CommsState {
  if (s.mail.some((m) => m.id === item.id)) throw new Error("duplicate mail id " + item.id);
  const rec: MailItem = { ...item, direction: "INBOUND", status: "APPROVED", decidedBy: null };
  return { ...s, mail: s.mail.concat([rec]) };
}

// Outbound mail starts as a DRAFT and must be submitted to Governance.
export function draftOutbound(s: CommsState, item: Omit<MailItem, "status" | "direction" | "decidedBy">): CommsState {
  if (s.mail.some((m) => m.id === item.id)) throw new Error("duplicate mail id " + item.id);
  const rec: MailItem = { ...item, direction: "OUTBOUND", status: "DRAFT", decidedBy: null };
  return { ...s, mail: s.mail.concat([rec]) };
}

function moveMail(s: CommsState, id: string, to: MailStatus, by: string | null): CommsState {
  const m = s.mail.find((x) => x.id === id);
  if (!m) throw new Error("unknown mail " + id);
  if (!canMailTransition(m.status, to)) throw new Error("illegal mail " + m.status + " -> " + to);
  return { ...s, mail: s.mail.map((x) => (x.id === id ? { ...x, status: to, decidedBy: by ?? x.decidedBy } : x)) };
}

export function submitToGovernance(s: CommsState, id: string): CommsState {
  return moveMail(s, id, "PENDING_GOV", null);
}

export function governanceDecide(s: CommsState, id: string, approve: boolean): CommsState {
  return moveMail(s, id, approve ? "APPROVED" : "REJECTED", GOVERNANCE_APPROVER);
}

export function markSent(s: CommsState, id: string): CommsState {
  return moveMail(s, id, "SENT", null);
}

// Calendar: a slot may not overlap another slot for the same owner.
export function bookSlot(s: CommsState, slot: CalendarSlot): CommsState {
  const a = Date.parse(slot.startsAt);
  const b = Date.parse(slot.endsAt);
  if (!(a < b)) throw new Error("slot must end after it starts");
  const clash = s.calendar.find(
    (c) => c.owner === slot.owner && Date.parse(c.startsAt) < b && a < Date.parse(c.endsAt),
  );
  if (clash) throw new Error("slot overlaps " + clash.id);
  return { ...s, calendar: s.calendar.concat([slot]) };
}
