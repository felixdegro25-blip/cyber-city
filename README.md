# Cyber-City Tactical HUD and Team Alpha

Files:
- index.html: standalone HUD. OLED black (#000000), neon red (#FF0000), neon blue (#0000FF). 16x8 grid with 7 districts and 1 unassigned block. Team Alpha telemetry panel and task state view. Data lives in the DISTRICTS, SQUAD, and TASKS arrays.
- supervisor.ts: Squad 01 decision engine (roles, task state machine, supervise pass, applyDecision).
- tests.ts: checks for the supervisor logic.

Roles: Alpha-01 Leader, Alpha-02 Visitor, Alpha-03 Problem Solver, Alpha-04 and Alpha-05 Developers.

Task states: QUEUED -> ASSIGNED -> IN_REVIEW -> DONE. IN_REVIEW -> ISSUE_OPEN -> FIXED -> IN_REVIEW. DONE -> ISSUE_OPEN when the Leader reopens low-quality work.

## Run locally
Open index.html in a browser. No build step, no dependencies.

Run the supervisor tests (requires js-exec in the Poke sandbox):
  js-exec /workspace/user/cyber-city/tests.ts

## Vite (optional)
  npm create vite@latest cyber-city -- --template vanilla
  copy index.html and supervisor.ts into the project root (index.html goes in the root, supervisor.ts in src/)
  npm install
  npm run dev        # local dev server
  npm run build      # output in dist/

## Deploy to Render or Railway
Static site: build command "npm run build", publish directory "dist" (Vite) or the folder containing index.html.

## GitHub
  git init && git add . && git commit -m "Cyber-City HUD"
  git remote add origin <your-repo-url> && git push -u origin main
Then connect the repo to Render or Railway as above.

Note: This is a standalone HUD. The live cyber-city-map and dr-snail.poke.site deployments are not updated by these files.
