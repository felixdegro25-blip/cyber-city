# Cyber-City Tactical HUD and Squad 01

Files:
- index.html: standalone HUD. OLED black (#000000), neon red (#FF0000), neon blue (#0000FF). 16x8 grid with 7 districts and 1 unassigned block. Squad panel, task state view, and a filterable comms and activity terminal. Data lives in the DISTRICTS, AGENTS, TASKS, and COMMS arrays.
- supervisor.ts: Squad 01 decision engine (agents, task state machine, supervise pass, applyDecision, comms logging helpers).
- tests.ts: checks for the supervisor logic, agent names and roles, and comms logging.

Agents:
- Vance-01: Lead Architect / Supervisor
- Kora-02: Visitor / Code Reviewer
- Cipher-03: Problemer / Bugfixer
- Torin-04: Dev 1 / Feature Builder
- Nyx-05: Dev 2 / Feature Builder

Task states: QUEUED -> ASSIGNED -> IN_REVIEW -> DONE. IN_REVIEW -> ISSUE_OPEN -> FIXED -> IN_REVIEW. DONE -> ISSUE_OPEN when Vance-01 reopens low-quality work.

Comms badges: red for issues and bugs, blue for reviews and fixes, cyan for other messages.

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
