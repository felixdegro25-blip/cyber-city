# T3 Tribunal: Draft Ledger and Workforce Notes
Status: DRAFT. Not ratified. Nothing here is committed to the statute ledger.

## Inputs read
- cc/debate_logs/pending_motion_D9.json: motion M-021-D9, status PENDING_PLENARY, recorded December 9, 2026. Title: Gruendung Distrikt D9 'Specializing' and Nexus Work & Career AG. Six provisions (district, job board, tiered listings, skill-tier entry, Nexus Academy training of 8 ticks per tier, salaries every 4 ticks with 12 percent tax).
- cc/debate_logs/results_S15.json: S15 re-votes. M-018B ANGENOMMEN (11 JA, 3 NEIN, 8 ENTHALTUNG). M-020A ANGENOMMEN (8 JA, 1 NEIN, 13 ENTHALTUNG). M-020B ANGENOMMEN (7 JA, 4 NEIN, 11 ENTHALTUNG). All three are heuristic-backend votes.
- Not read in this run: cc/run_S16_pulse.ts (contains simulated pulse motions P-D2-01, P-D6-01, P-D7-01, P-D9-01 and their impact vectors) and any S16 or S02 results file. The S16 and S02 motion texts and the outcome of P-D9-01 are therefore NOT confirmed here.

## Proposed GBl additions (for ratification only)
- GBl. 022: M-021-D9, D9 Specializing district and Nexus Work & Career AG. Pending plenary vote.
- The next GBl number follows the existing GBl. 021 (M-020B) in the ledger.

## Open items for Felix (from pending_motion_D9 and this review)
1. Confirm the D9 district as a full citizen district. The HUD grid and referendum interests cover D1 to D7 only.
2. Confirm the employer list and whether Nexus Work & Career AG becomes a roster entity.
3. Confirm tier thresholds and salaries: Junior 300, Mid 450, Specialist 650, Lead 900 CCC.
4. Confirm the training length of 8 ticks.
5. Confirm the heartbeat interval. The code comment says 15 minutes, but the pending note asked to confirm 30.
6. Confirm the P-D9-01 wage values, which the S16 pulse file defines as a simulated item.

## Next steps
- Read run_S16_pulse.ts and its results file, then update this draft.
- Do not write statutes to the ledger until the plenary vote is recorded.
