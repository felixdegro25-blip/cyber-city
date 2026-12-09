// Starts the campus learning session for all non-KKH citizens and prints the session_state.json text to stdout.
import { buildCitizenRoster, startCampusLearningSession, getCampusLearningStatus, serializeCampusSession } from "./supervisor.ts";
const until = "2026-12-10T00:00:00.000Z";
const { session } = startCampusLearningSession(buildCitizenRoster(200), until);
console.log(serializeCampusSession(session, new Date().toISOString()));
console.error("status " + JSON.stringify(getCampusLearningStatus()));
