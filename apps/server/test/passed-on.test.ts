import { test } from "node:test";
import assert from "node:assert/strict";
import { chatSettings } from "../src/chat/settings.ts";
import { clearModelListCache, listModels } from "../src/model/list.ts";
import { passedOn } from "../src/model/passed-on.ts";

test("a model that is asked here and runs at a company is not taken for one on this computer", async () => {
  for (const name of ["large:120b-cloud", "coder:480b-cloud", "medium:cloud", "Medium:Cloud "]) assert.equal(passedOn(name), true, name);
  for (const name of ["large:120b", "cloudy:7b", "cloud-writer:7b", "small", "maker/small-7b"]) assert.equal(passedOn(name), false, name);
  const env = { AGNTI_MODEL_URL: "http://127.0.0.1:11434" };
  assert.throws(() => chatSettings({ ...env, AGNTI_MODEL: "large:120b-cloud" }), /runs on a company's computers/);
  assert.equal(chatSettings({ ...env, AGNTI_MODEL: "large:120b" })?.model, "large:120b");
  clearModelListCache();
  const reply = (async () => new Response(JSON.stringify({ data: [{ id: "small:7b" }, { id: "large:120b-cloud" }] }))) as typeof fetch;
  assert.deepEqual(await listModels({ baseUrl: "http://127.0.0.1:11434", model: "x" } as never, reply), ["small:7b"]);
  clearModelListCache();
});
