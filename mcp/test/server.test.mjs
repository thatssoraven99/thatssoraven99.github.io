// End-to-end test: launches the built server exactly like Claude Desktop would,
// then calls each tool and checks the answers. Uses a throwaway copy of the closet.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

let client, dir;
const call = async (name, args = {}) => {
  const res = await client.callTool({ name, arguments: args });
  assert.ok(!res.isError, `${name} returned an error: ${res.content?.[0]?.text}`);
  return JSON.parse(res.content[0].text);
};

before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "closet-test-"));
  client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(
    new StdioClientTransport({
      command: "node",
      args: ["dist/index.js"],
      env: { ...process.env, CLOSET_DATA_PATH: path.join(dir, "closet.json") },
      stderr: "ignore",
    }),
  );
});
after(async () => {
  await client?.close();
  await rm(dir, { recursive: true, force: true });
});

test("lists exactly the 4 tools", async () => {
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), ["add_item", "list_items", "search_items", "suggest_outfit"]);
  for (const t of tools) assert.ok(t.description.length > 40, `${t.name} needs a real description`);
});

test("list_items filters by category and color", async () => {
  const all = await call("list_items");
  assert.equal(all.count, 20);
  const blackShoes = await call("list_items", { category: "shoes", color: "black" });
  assert.deepEqual(blackShoes.items.map((i) => i.id).sort(), ["black-ankle-boots", "black-thigh-high-boots"]);
});

test("search_items finds satin, plaid and thigh-high", async () => {
  assert.equal((await call("search_items", { query: "satin" })).count, 2);
  assert.equal((await call("search_items", { query: "plaid" })).items[0].id, "red-plaid-button-down");
  assert.equal((await call("search_items", { query: "thigh-high" })).items[0].id, "black-thigh-high-boots");
  assert.equal((await call("search_items", { query: "black satin" })).count, 1);
});

test("suggest_outfit: cocktail mixer at 40°F uses only owned, warm, dressy pieces", async () => {
  const owned = new Set((await call("list_items")).items.map((i) => i.id));
  const r = await call("suggest_outfit", { occasion: "cocktail mixer", temperature_f: 40 });
  assert.ok(r.outfit.length >= 3);
  for (const p of r.outfit) assert.ok(owned.has(p.id), `${p.id} is not in the closet`);
  assert.ok(r.outfit.some((p) => p.category === "outerwear"), "40°F needs a coat");
  assert.ok(r.outfit.some((p) => p.category === "shoes"));
  assert.equal(r.grabList.length, r.outfit.length);
});

test("suggest_outfit: exclude_ids works like swiping a piece away", async () => {
  const first = await call("suggest_outfit", { occasion: "cocktail mixer", temperature_f: 40 });
  const shoe = first.outfit.find((p) => p.category === "shoes");
  const second = await call("suggest_outfit", { occasion: "cocktail mixer", temperature_f: 40, exclude_ids: [shoe.id] });
  assert.ok(!second.outfit.some((p) => p.id === shoe.id));
});

test("add_item saves a piece that search can then find", async () => {
  const { item } = await call("add_item", {
    name: "Green plaid midi skirt",
    category: "bottom",
    color: "green",
    location: "Walk-in, Rack 2",
    pattern: "plaid",
    seasons: ["fall", "winter"],
    styles: ["work", "casual"],
  });
  assert.equal(item.id, "green-plaid-midi-skirt");
  assert.equal((await call("search_items", { query: "green plaid" })).items[0].id, item.id);
  assert.equal((await call("list_items")).count, 21);
});

test("bad input is rejected by the schema", async () => {
  const res = await client.callTool({ name: "list_items", arguments: { category: "hats" } });
  assert.ok(res.isError);
});
