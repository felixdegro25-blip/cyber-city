// Splits tasks/catalog_v4_expansion.json into one sub-catalog per category under tasks/catalogs/. Run: js-exec /workspace/user/cc/tasks/split_catalog.ts
const fs = require("fs");
const src = JSON.parse(fs.readFileSync("/workspace/user/cc/tasks/catalog_v4_expansion.json", "utf8"));
const byCat: Record<string, any[]> = {};
for (const t of src.tasks) (byCat[t.category] ||= []).push(t);
const written: string[] = [];
for (const cat of Object.keys(byCat)) {
  const out = { version: 4, category: cat, source: "catalog_v4_expansion.json", tasks: byCat[cat] };
  const file = "/workspace/user/cc/tasks/catalogs/" + cat.toLowerCase() + ".json";
  fs.writeFileSync(file, JSON.stringify(out, null, 2) + "\n");
  written.push(cat + " " + byCat[cat].length + " " + file);
}
console.log(written.join("\n"));
