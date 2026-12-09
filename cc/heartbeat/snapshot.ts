// Publishes the live HUD snapshot atomically (temp file, then rename), so the page never reads a half-written file.
import { writeFileSync, renameSync } from "fs";

export function publishSnapshot(path: string, json: string): void {
  const tmp = path + ".tmp";
  JSON.parse(json); // refuse to publish anything that is not valid JSON
  writeFileSync(tmp, json);
  renameSync(tmp, path);
}
