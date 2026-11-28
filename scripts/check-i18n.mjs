// Verifies that every static translation key used in src/ exists in messages/ru.json,
// and that kk.json / en.json have exactly the same keys as ru.json.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const flat = (obj, prefix = "") =>
  Object.entries(obj).flatMap(([k, v]) =>
    v && typeof v === "object" ? flat(v, `${prefix}${k}.`) : [`${prefix}${k}`],
  );
const load = (l) => JSON.parse(readFileSync(`messages/${l}.json`, "utf8"));
const ru = new Set(flat(load("ru")));
let failed = false;

for (const l of ["kk", "en"]) {
  const keys = new Set(flat(load(l)));
  for (const k of ru) if (!keys.has(k)) { console.error(`${l}: missing ${k}`); failed = true; }
  for (const k of keys) if (!ru.has(k)) { console.error(`${l}: extra ${k}`); failed = true; }
}

const files = [];
const walk = (d) => readdirSync(d).forEach((f) => {
  const p = join(d, f);
  statSync(p).isDirectory() ? walk(p) : /\.(tsx?|mjs)$/.test(p) && files.push(p);
});
walk("src");

for (const file of files) {
  const src = readFileSync(file, "utf8");
  const vars = {};
  for (const m of src.matchAll(/const (\w+) = (?:await )?(?:useTranslations|getTranslations)\((?:"(\w+)"|\{[^}]*namespace: "(\w+)"[^}]*\})\)/g)) {
    vars[m[1]] = m[2] ?? m[3];
  }
  for (const [v, ns] of Object.entries(vars)) {
    for (const m of src.matchAll(new RegExp(`\\b${v}(?:\\.has)?\\("([\\w.]+)"`, "g"))) {
      const key = `${ns}.${m[1]}`;
      if (!ru.has(key)) { console.error(`${file}: missing key ${key}`); failed = true; }
    }
  }
}
if (failed) process.exit(1);
console.log(`i18n OK (${ru.size} keys, ${files.length} files)`);
