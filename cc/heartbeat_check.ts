// Local dry run of one heartbeat cycle without the Poke runtime (not used by the trigger).
import { buildCitizenRoster } from "./supervisor.ts";
import { createCity, tick } from "./city/engine.ts";
let s = createCity(buildCitizenRoster(200));
for (let h = 0; h < 4; h++) { const r = tick(s, h * 4); s = r.state; console.log("tick", r.state.tick, "moves", r.moves.length, "incidents", r.newIncidents.length, "txs", r.txs.length, "balanced", r.balanced); }
