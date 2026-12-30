// Takes a new copy of Routes' facts into the repository: node tools/plan-facts.mjs <path to its registry.json>
// Only what AGNTI reads is kept. AGNTI looks for newer ones by itself; this is what it knows before it has.
import { readFileSync, writeFileSync } from "node:fs";
const all = JSON.parse(readFileSync(process.argv[2], "utf8"));
const kept = {
  version: all.version, built: all.built,
  credit: "Facts from Routes (https://routes.sh), CC BY 4.0. Only a part of them is here; what is here was not changed.", endings: all.endings,
  plans: all.plans.map(({ id, name, company, price, allowance, resets, data, tiers, rules, routes }) => ({
    id, name, company, price, allowance, resets, data, rules, tiers: tiers.map((t) => ({ id: t.id, name: t.name, price: t.price })), routes: routes.map((r) => ({ id: r.id, name: r.name, rules: r.rules, spending: r.spending })),
  })),
};
const to = new URL("../apps/server/src/ais/adapters/plan-facts.json", import.meta.url);
writeFileSync(to, `${JSON.stringify(kept, null, 1).replace(/\n {4,}/g, " ")}\n`);
console.log(`${kept.plans.length} plans, ${kept.endings.length} endings, of ${kept.built}`);
