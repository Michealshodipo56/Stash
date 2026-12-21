import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

test("Aidex HTTP preview: real PostgreSQL schema, isolation, session lifecycle and blocked payments", { timeout: 90000 }, async () => {
  const origin = "http://127.0.0.1:31872";
  const preload = fileURLToPath(new URL("./pglite-http-fixture.cjs", import.meta.url));
  const child = spawn(process.execPath, ["--require", preload, "node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", "31872"], {
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env, NODE_ENV: "production", VERCEL: "", VERCEL_ENV: "",
      NEXT_PUBLIC_AIDEX_DURABLE_PREVIEW: "enabled", AIDEX_FALLBACK_MODE: "isolated-preview",
      AIDEX_FALLBACK_DATABASE_URL: "postgresql://fixture:fixture@ep-test.aidex-fallback-fixture.invalid/aidex_fallback",
      AIDEX_FALLBACK_SIGNUP: "enabled", AIDEX_FALLBACK_ORIGIN: origin,
    },
  });
  let log = "";
  child.stdout.on("data", (chunk) => log += chunk);
  child.stderr.on("data", (chunk) => log += chunk);
  const request = async (path, { method="GET", data, cookie, from=origin }={}) => {
    const response = await fetch(origin + path, { method, redirect:"manual", headers: {
      origin:from, ...(cookie ? {cookie} : {}), ...(data ? {"content-type":"application/json"} : {}),
    }, ...(data ? {body:JSON.stringify(data)} : {}) });
    const text = await response.text();
    let body;
    try { body = JSON.parse(text); } catch { body = text; }
    return { response, status:response.status, body };
  };
  const cookie = (out) => out.response.headers.get("set-cookie")?.split(";")[0];
  try {
    let health;
    for (let tries = 0; tries < 100; tries++) {
      health = await request("/api/health").catch(() => null);
      if (health?.status === 200) break;
      if (child.exitCode !== null) throw new Error(log);
      await delay(250);
    }
    assert.equal(health?.body?.accountsReady, true, log);
    assert.equal(health?.body?.paymentsReady, false);
    assert.equal((await request("/signup")).status, 200);
    assert.equal((await request("/api/goals")).status, 401);
    assert.equal((await request("/api/auth/session")).body.user, null);
    const fixture = (name) => ({name, email:name+"@example.test", password:"Only sample password 32!"});
    const make = (name) => request("/api/auth/signup", {method:"POST", data:fixture(name)});
    const a = await make("Alice"), b = await make("Bob");
    assert.equal(a.status, 201, log); assert.equal(b.status, 201, log);
    assert.match(a.response.headers.get("set-cookie"), /HttpOnly/i);
    assert.doesNotMatch(JSON.stringify(a.body), /password|hash|token/i);
    assert.equal((await make("ALICE")).status, 409);
    const aCookie = cookie(a), bCookie = cookie(b);
    const login = await request("/api/auth/login", {method:"POST", data:{phoneOrEmail:"ALICE@example.test",password:fixture("Alice").password}});
    assert.equal(login.status, 200, log);
    assert.notEqual(cookie(login), aCookie);
    assert.equal((await request("/api/auth/login", {method:"POST",data:{phoneOrEmail:"alice@example.test",password:"wrong"}})).status,401);
    assert.equal((await request("/api/auth/session", {cookie:aCookie})).body.user.id, a.body.user.id);
    assert.equal((await request("/api/auth/session", {cookie:"aidex_preview=" + "f".repeat(64)})).body.user, null);
    const goal = {title:"Laptop",targetAmount:1200,deadline:"2032-03-12",frequency:"monthly",type:"individual"};
    assert.equal((await request("/api/goals", {method:"POST",data:goal,cookie:aCookie,from:"https://other.invalid"})).status,403);
    const added = await request("/api/goals", {method:"POST",data:goal,cookie:aCookie});
    assert.equal(added.status, 201, log);
    const {id} = added.body.goal;
    assert.equal((await request("/api/goals/" + id, {cookie:bCookie})).status,404);
    assert.equal((await request("/api/goals/" + id, {method:"PATCH",data:{title:"Edited"},cookie:bCookie})).status,404);
    assert.equal((await request("/api/goals/" + id, {method:"DELETE",cookie:bCookie})).status,404);
    assert.equal((await request("/api/users?id=" + a.body.user.id, {cookie:bCookie})).status,404);
    assert.deepEqual((await request("/api/goals", {cookie:bCookie})).body.goals, []);
    const edited = await request("/api/goals/" + id, {method:"PATCH",data:{title:"Updated"},cookie:aCookie});
    assert.equal(edited.status,200,log);
    assert.equal((await request("/api/goals/" + id, {cookie:aCookie})).body.goal.title,"Updated");
    assert.doesNotMatch(JSON.stringify(edited.body), /bank|wallet|funding/i);
    assert.equal((await request("/dashboard", {cookie:aCookie})).status, 200);
    assert.equal((await request("/goals/" + id + "/fund",{cookie:aCookie})).status, 307);
    for (const path of ["/api/contributions","/api/onboard","/api/withdrawals","/api/members/add"]) {
      assert.equal((await request(path,{method:"POST",data:{},cookie:aCookie})).status,503,path);
    }
    assert.equal((await request("/api/payouts",{cookie:aCookie})).status,503);
    assert.equal((await request("/api/goals/" + id, {method:"DELETE",cookie:aCookie})).status,200);
    assert.equal((await request("/api/goals/" + id, {cookie:aCookie})).status,404);
    assert.equal((await request("/api/auth/logout", {method:"POST",cookie:aCookie})).status,200);
    assert.equal((await request("/api/auth/session", {cookie:aCookie})).body.user,null);
    assert.equal((await request("/api/auth/session", {cookie:cookie(login)})).body.user.id,a.body.user.id);
  } finally {
    if (child.exitCode === null) { child.kill(); await once(child, "exit"); }
  }
});
