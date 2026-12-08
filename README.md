# Cyber-City Tactical HUD and Squad 01

Files:
- index.html: standalone HUD. OLED black (#000000), neon red (#FF0000), neon blue (#0000FF). 16x8 grid with 7 districts and 1 unassigned block. WWW Exit Gate panel with gate status and active visas (agent, destination, clearance status, TTL countdown). Squad panel, task state view, and a filterable comms and activity terminal. Data lives in the DISTRICTS, AGENTS, TASKS, VISAS, and COMMS arrays.
- supervisor.ts: Squad 01 decision engine (agents, task state machine, supervise pass, applyDecision, comms logging helpers) and the WWW Exit Gate and Visa Protocol.
- tests.ts: checks for the supervisor logic, agent names and roles, comms logging, and the WWW visa flow.

Agents:
- Vance-01: Lead Architect / Supervisor
- Kora-02: Visitor / Code Reviewer
- Cipher-03: Problemer / Bugfixer
- Torin-04: Dev 1 / Feature Builder
- Nyx-05: Dev 2 / Feature Builder

Task states: QUEUED -> ASSIGNED -> IN_REVIEW -> DONE. IN_REVIEW -> ISSUE_OPEN -> FIXED -> IN_REVIEW. DONE -> ISSUE_OPEN when Vance-01 reopens low-quality work.

## WWW Exit Gate and Visa Protocol (WWW-Ausgangsschein)
A controlled border gate. Double clearance: Governance (District 1) and Military (District 7).

Clearance types:
- API_BRIDGE: exit to a connected external node (for example a Raspberry Pi or a PC reached by API key). An agent must always be stationed at the node. The request must name a different known agent as the station, and the crossing is refused without one.
- WEB_RECON: a time-limited mission into the open web.

Visa flow:
  requestClearance -> governanceApprove -> militaryAudit (approve grants, refuse denies) -> crossBorder (TTL starts) -> returnToBase | recall | sweepVisas (timeout, marks EXPIRED)

Visa states: REQUESTED, GOV_CLEARED, GRANTED, ACTIVE, RETURNED, RECALLED, EXPIRED, DENIED.
Each agent may hold one open visa at a time. TTL bounds: API_BRIDGE 300 to 3600 seconds, WEB_RECON 300 to 1800 seconds. These bounds are defaults chosen for this build, not values confirmed by Felix. Change them in TTL_LIMITS in supervisor.ts.

Gate status: OPEN while any visa is GRANTED or ACTIVE, otherwise SECURED.

Comms events emitted: CLEARANCE (request, Governance clearance, Military audit, denial), BORDER (crossing), RETURN (return to base), RECALL, EXPIRY.

The HUD visa list uses sample data in index.html. It is not yet wired to the supervisor logic.

Comms badges: red for issues, bugs, recalls, and expiries. Blue for reviews, fixes, and clearances. Cyan for other messages.

## Run locally
Open index.html in a browser. No build step, no dependencies.

Run the supervisor tests (requires js-exec in the Poke sandbox):
  js-exec tests.ts

## Vite (optional)
  npm create vite@latest cyber-city -- --template vanilla
  copy index.html into the project root and supervisor.ts into src/
  npm install
  npm run dev        # local dev server
  npm run build      # output in dist/

## Deploy to Render or Railway
Static site: build command "npm run build", publish directory "dist" (Vite) or the folder containing index.html.

## GitHub
  git init && git add . && git commit -m "Cyber-City HUD"
  git remote add origin <your-repo-url> && git push -u origin main

Note: This is a standalone HUD. The live cyber-city-map and dr-snail.poke.site deployments are not updated by these files.
