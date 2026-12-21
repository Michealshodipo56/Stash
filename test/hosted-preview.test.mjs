import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { GET } from "../app/api/health/route.ts";
import { blockLegacyHostedApi } from "../lib/hosted-preview.ts";

test("hosted account and payment handlers fail closed", (t) => {
  const oldMode = process.env.NODE_ENV;
  const oldVercel = process.env.VERCEL;
  t.after(() => {
    if (oldMode === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = oldMode;
    if (oldVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = oldVercel;
  });
  delete process.env.VERCEL;
  process.env.NODE_ENV = "development";
  assert.equal(blockLegacyHostedApi(), null);
  process.env.VERCEL = "1";
  assert.equal(blockLegacyHostedApi()?.status, 503);
  delete process.env.VERCEL;
  process.env.NODE_ENV = "production";
  const response = blockLegacyHostedApi();
  assert.equal(response?.status, 503);
  assert.equal(response?.headers.get("cache-control"), "no-store");
});

test("every legacy route method retains the hosted gate", () => {
  const root = new URL("../app/api/", import.meta.url);
  const paths = readdirSync(root, { recursive: true }).filter(
    (path) => path.endsWith("/route.ts") && path !== "health/route.ts",
  );
  assert.ok(paths.length > 0);
  for (const path of paths) {
    const source = readFileSync(new URL(path, root), "utf8");
    const handlers = source.split(/^export async function /m).slice(1);
    assert.ok(handlers.length > 0, path);
    for (const handler of handlers) {
      assert.match(handler, /^\w+\([\s\S]*?\) \{\n  const hostedBlock = blockLegacyHostedApi\(\);\n  if \(hostedBlock\) return hostedBlock;/, path);
    }
  }
});

test("liveness doesn't claim account or payment readiness", async () => {
  const response = GET();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    status: "alive", mode: "preview", accountsReady: false, paymentsReady: false,
  });
});
