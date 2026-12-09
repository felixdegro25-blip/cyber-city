// File I/O for the CPI ledger. Atomic write (temp, then rename) and validated load, like the other stores.
import { writeFileSync, readFileSync, existsSync, renameSync } from "fs";
import { type CpiLedger, emptyLedger, validateLedger, CpiError } from "./cpi.ts";

export function loadLedger(path: string): CpiLedger {
  if (!existsSync(path)) return emptyLedger();
  let parsed: any;
  try { parsed = JSON.parse(readFileSync(path, "utf8")); } catch (e) { throw new CpiError("ledger file is not valid JSON: " + path); }
  const problems = validateLedger(parsed);
  if (problems.length) throw new CpiError("ledger file failed validation: " + problems.join("; "));
  return parsed as CpiLedger;
}

export function saveLedger(path: string, l: CpiLedger): void {
  const problems = validateLedger(l);
  if (problems.length) throw new CpiError("refusing to save invalid ledger: " + problems.join("; "));
  const tmp = path + ".tmp";
  writeFileSync(tmp, JSON.stringify(l, null, 2));
  renameSync(tmp, path);
}
