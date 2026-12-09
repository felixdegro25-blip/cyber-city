// Creates the persisted Phase 1 city state and an empty Phase 3 queue from the squad seed, through the store's validated save path. Run once: js-exec /workspace/user/cc/hud/init_state.ts
import { existsSync } from "fs";
import { seedSquad } from "../state/seed.ts";
import { saveState } from "../state/store.ts";
import * as Q from "../queue/queue.ts";
const STATE = "/workspace/user/cc/state/city.json";
const QUEUE = "/workspace/user/cc/queue/queue.json";
if (existsSync(STATE) || existsSync(QUEUE)) { console.log("state already exists; not overwriting"); }
else {
  saveState(STATE, seedSquad());
  Q.saveQueue(QUEUE, Q.emptyQueue());
  console.log("initialised state and queue from the squad seed");
}
