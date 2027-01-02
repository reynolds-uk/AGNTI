// Takes a new copy of Routes' facts into the repository: node tools/plan-facts.mjs <path to its registry.json> [<path to its credits.json>]
// Only what AGNTI reads is kept. AGNTI looks for newer ones by itself; this is what it knows before it has.
import { readFileSync, writeFileSync } from "node:fs";
const all = JSON.parse(readFileSync(process.argv[2], "utf8"));
const here = (name) => new URL(`../apps/server/src/ais/adapters/${name}.json`, import.meta.url);
/** The plans that are here already: each has its way in plan-facts.ts. A new one is put in both by hand. */
const OURS = new Set(JSON.parse(readFileSync(here("plan-facts"), "utf8")).plans.map((p) => p.id));
const kept = {
  version: all.version, built: all.built,
  credit: "Facts from Routes (https://routes.sh), CC BY 4.0. Only a part of them is here; what is here was not changed.", endings: all.endings,
  plans: all.plans.filter((p) => OURS.has(p.id)).map(({ id, name, company, price, allowance, resets, data, tiers, rules, routes }) => ({
    id, name, company, price, allowance, resets, data, rules, tiers: tiers.map((t) => ({ id: t.id, name: t.name, price: t.price, ...(t.by_model === undefined ? {} : { by_model: Object.fromEntries(Object.entries(t.by_model).map(([m, a]) => [m, { amount: a.amount }])) }) })), routes: routes.map((r) => ({ id: r.id, name: r.name, rules: r.rules, spending: r.spending })),
  })),
};
writeFileSync(here("plan-facts"), `${JSON.stringify(kept, null, 1).replace(/\n {4,}/g, " ")}\n`);
console.log(`${kept.plans.length} plans, ${kept.endings.length} endings, of ${kept.built}`);

// What each model costs by use, for the companies AGNTI connects with a key. The others say so themselves in their lists.
if (process.argv[3] !== undefined) {
  const credits = JSON.parse(readFileSync(process.argv[3], "utf8")), SELLERS = Object.keys(JSON.parse(readFileSync(here("model-prices"), "utf8")).sellers);
  const prices = {
    version: credits.version, read: credits.read, credit: "Prices gathered by models.dev (https://models.dev, MIT), as Routes (https://routes.sh) passes them on. US dollars for a million tokens: in, out.",
    sellers: Object.fromEntries(SELLERS.map((id) => [id, { models: Object.fromEntries(Object.entries(credits.sellers[id].models).map(([model, [name, ...numbers]]) => [model, [name, ...numbers.slice(0, 2)]])) }])),
  };
  writeFileSync(here("model-prices"), `${JSON.stringify(prices, null, 1).replace(/\n {5,}/g, " ").replace(/\n {4}\]/g, " ]")}\n`);
  console.log(`prices of ${SELLERS.length} companies, read on ${prices.read}`);
}
