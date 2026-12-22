import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { planningLoopback } from "./planning-loopback.mjs";

const origin = "https://aidex-planning.example.test";
const canonical = new URL(origin).host;
const secret = "Only sample passphrase #15";
const preload = fileURLToPath(new URL("./pglite-http-fixture.cjs", import.meta.url));
async function withApp({ env, mode, db, originValue = origin }, fn) {
  const child = spawn(process.execPath, ["--require", preload, "node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", "31873"], {
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, NODE_ENV:"production", VERCEL:"1", VERCEL_ENV:env,
      NEXT_PUBLIC_AIDEX_PLANNING_ONLY:"enabled", AIDEX_PLANNING_MODE:mode, AIDEX_PLANNING_ORIGIN:originValue,
      AIDEX_PLANNING_DATABASE_URL:"postgresql://fixture:fixture@ep-test.aidex-fallback-fixture.invalid/"+db,
      AIDEX_FALLBACK_MODE:"isolated-preview", AIDEX_FALLBACK_SIGNUP:"enabled",
    },
  });
  let log = "";
  child.stdout.on("data", chunk => log += chunk); child.stderr.on("data", chunk => log += chunk);
  function request(path, {method="GET",data,cookie,from=origin,host=canonical}={}) {
    return planningLoopback(31873,path,{method,data,cookie,from,host});
  }
  try {
    let health;
    for(let i=0;i<80;i++){
      health=await request("/api/health").catch(()=>null);
      if(health?.status===200) break;
      if(child.exitCode!==null) throw new Error(log);
      await delay(250);
    }
    assert.equal(health?.status,200,log);
    return await fn(request,health,()=>log);
  } finally {
    if(child.exitCode===null){const stopped=once(child,"exit");child.kill();await stopped;}
  }
}
const enroll=(request,email,code,extra={})=>request("/api/auth/signup",{method:"POST",data:{name:"Fixture",email,password:secret,inviteCode:code},...extra});
const cookie=(result)=>result.cookieHeader?.split(";")[0];
test("real Next production-mode planning flow with a disposable PostgreSQL fixture", {timeout:90000}, async()=>{
  await withApp({env:"production",mode:"production",db:"aidex_planning"}, async(request,health,log)=>{
    assert.deepEqual(health.body,{status:"alive",mode:"planning",accountsReady:true,paymentsReady:false},log());
    assert.match((await request("/")).body,/Give your next goal a plan/);
    assert.match((await request("/signup")).body,/Use your invitation/);
    assert.equal((await enroll(request,"alice@example.test")).status,400);
    assert.equal((await enroll(request,"fake@example.test","a".repeat(64))).status,403);
    assert.equal((await enroll(request,"expired@example.test","c".repeat(64))).status,403);
    assert.equal((await enroll(request,"alice@example.test","a".repeat(64),{from:"https://other.test"})).status,403);
    assert.equal((await enroll(request,"alice@example.test","a".repeat(64),{host:"other.test"})).status,421);
    const outcomes = await Promise.all([enroll(request,"alice@example.test","a".repeat(64)),enroll(request,"alice@example.test","a".repeat(64))]);
    assert.deepEqual(outcomes.map(x=>x.status).sort(),[201,403],log());
    const a=outcomes.find(x=>x.status===201), aCookie=cookie(a);
    assert.match(a.cookieHeader,/^__Host-aidex-planning=/i);
    assert.match(a.cookieHeader,/; HttpOnly(?:;|$)/i);
    assert.match(a.cookieHeader,/; Secure(?:;|$)/i);
    assert.doesNotMatch(JSON.stringify(a.body),/password|inviteCode|token_hash/i);
    const b=await enroll(request,"bob@example.test","b".repeat(64));
    assert.equal(b.status,201,log());
    const data={title:"Offline plan",targetAmount:2340.25,deadline:"2030-10-14",frequency:"monthly"};
    const g=await request("/api/goals",{method:"POST",data,cookie:aCookie});
    assert.equal(g.status,201,log());
    assert.equal(g.body.goal.targetAmount,2340.25);
    assert.equal((await request("/api/goals/"+g.body.goal.id,{cookie:cookie(b)})).status,404);
    const loggedIn=await request("/api/auth/login",{method:"POST",data:{phoneOrEmail:"ALICE@example.test",password:secret}});
    assert.equal(loggedIn.status,200,log());
    assert.equal((await request("/api/goals/"+g.body.goal.id,{cookie:cookie(loggedIn)})).body.goal.title,"Offline plan");
    assert.equal((await request("/api/auth/session",{cookie:"aidex_session="+"f".repeat(64)})).body.user,null);
    assert.equal((await request("/api/auth/logout",{method:"POST",cookie:aCookie})).status,200);
    assert.equal((await request("/api/auth/session",{cookie:aCookie})).body.user,null);
    for(const path of ["/api/contributions","/api/onboard","/api/withdrawals","/api/members/add"]){
      assert.equal((await request(path,{method:"POST",data:{},cookie:cookie(loggedIn)})).status,503,path);
    }
    assert.equal((await request("/api/payouts",{cookie:cookie(loggedIn)})).status,503);
    for(const path of ["/onboarding","/payouts","/goals/"+g.body.goal.id+"/fund"]) {
      assert.equal((await request(path,{cookie:cookie(loggedIn)})).status,307,path);
    }
  });
});
test("stage mode works only in Preview with its separate database; wrong configuration fails closed", {timeout:90000}, async()=>{
  await withApp({env:"preview",mode:"staging",db:"aidex_planning_staging"}, async(request,health,log)=>{
    assert.equal(health.body.accountsReady,true,log());
    assert.equal((await enroll(request,"alice@example.test","a".repeat(64))).status,201,log());
  });
  for(const config of [
    {env:"preview",mode:"production",db:"aidex_planning"},
    {env:"production",mode:"production",db:"aidex_fallback"},
    {env:"production",mode:"production",db:"aidex_planning",originValue:"http://aidex-planning.example.test"},
  ]) await withApp(config,async(request,health,log)=>{
    assert.equal(health.body.accountsReady,false,log());
    assert.equal((await enroll(request,"alice@example.test","a".repeat(64))).status,503);
  });
});
