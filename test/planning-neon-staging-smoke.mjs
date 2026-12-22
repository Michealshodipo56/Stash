// Runs a production build on loopback against the dedicated, opted-in staging database.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { neon } from "@neondatabase/serverless";
import { planningLoopback } from "./planning-loopback.mjs";

const host="aidex-neon-staging.example.test", origin="https://"+host;
const port=31874;
function verifyURL(raw) {
  const u=new URL(raw);
  if (u.protocol!=="postgresql:" || u.pathname!=="/aidex_planning_staging" ||
      !u.hostname.endsWith(".neon.tech")) throw new Error("Not the dedicated Neon staging database.");
  return u;
}
async function run() {
  if (process.env.AIDEX_REAL_STAGING_CONFIRM!=="separate-synthetic-fixtures") {
    throw new Error("Explicitly opt in to writing temporary synthetic staging rows.");
  }
  const dbUrl=process.env.AIDEX_REAL_STAGING_APP_URL;
  const adminUrl=process.env.AIDEX_REAL_STAGING_ADMIN_URL;
  const app=verifyURL(dbUrl), admin=verifyURL(adminUrl);
  if (app.hostname.replace(/-pooler(?=\.)/,"")!==admin.hostname.replace(/-pooler(?=\.)/,"") ||
      app.username===admin.username) throw new Error("Use the same staging endpoint with separate app and cleanup roles.");
  const sql=neon(adminUrl,{fetchOptions:{cache:"no-store"}});
  const id=randomBytes(8).toString("hex");
  const users=["a","b"].map(x=>({
    email:"smoke-"+id+"-"+x+"@example.test",
    inviteCode:randomBytes(32).toString("hex"),password:randomBytes(20).toString("hex"),name:"Synthetic "+x,
  }));
  const emails=users.map(x=>x.email);
  let child;
  const request=async(path, options={})=>{
    const out=await planningLoopback(port,path,{...options,host,from:origin});
    return {...out,cookie:out.cookieHeader?.split(";")[0]};
  };
  try {
    for(const user of users){
      const digest=createHash("sha256").update(user.inviteCode).digest("hex");
      await sql.query("INSERT INTO aidex_preview.invites(email,token_hash,expires_at) VALUES($1,$2,now()+interval '10 minutes')",[user.email,digest]);
    }
    const safeEnv={...process.env};
    delete safeEnv.AIDEX_REAL_STAGING_ADMIN_URL;
    delete safeEnv.AIDEX_REAL_STAGING_APP_URL;
    child=spawn(process.execPath,["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p",String(port)],{
      stdio:"ignore",env:{...safeEnv,NODE_ENV:"production",VERCEL:"1",VERCEL_ENV:"preview",
        NEXT_PUBLIC_AIDEX_PLANNING_ONLY:"enabled",AIDEX_PLANNING_MODE:"staging",
        AIDEX_PLANNING_ORIGIN:origin,AIDEX_PLANNING_DATABASE_URL:dbUrl},
    });
    let health;
    for(let i=0;i<80;i++){
      health=await request("/api/health").catch(()=>null);
      if(health?.status===200) break;
      if(child.exitCode!==null) throw new Error("Local Next server did not start.");
      await delay(250);
    }
    assert.equal(health?.body?.accountsReady,true,"staging accounts readiness");
    assert.equal(health?.body?.paymentsReady,false);
    const [a,b]=await Promise.all(users.map(data=>request("/api/auth/signup",{method:"POST",data})));
    assert.equal(a.status,201,"first invite accepted");assert.equal(b.status,201,"second invite accepted");
    assert.equal((await request("/api/auth/signup",{method:"POST",data:users[0]})).status,403,"invite reuse rejected");
    const goal=await request("/api/goals",{method:"POST",cookie:a.cookie,data:{
      title:"Synthetic staging plan",type:"individual",targetAmount:"950.12",deadline:"2032-03-12",frequency:"monthly"}});
    assert.equal(goal.status,201,"owned planning write");
    assert.equal((await request("/api/goals/"+goal.body.goal.id,{cookie:b.cookie})).status,404,"no cross-account access");
    assert.equal((await request("/api/payouts",{cookie:a.cookie})).status,503,"payment disabled");
    await request("/api/auth/logout",{method:"POST",cookie:a.cookie});
    assert.equal((await request("/api/auth/session",{cookie:a.cookie})).body.user,null,"session revoked");
  } finally {
    if(child && child.exitCode===null){const stopped=once(child,"exit");child.kill();await stopped;}
    const [$a,$b]=emails;
    // Tenant-specific global rate counters are intentionally not reset by a smoke check.
    await sql.transaction([
      sql.query("DELETE FROM aidex_preview.goals WHERE owner_id IN (SELECT id FROM aidex_preview.accounts WHERE email IN ($1,$2))",[$a,$b]),
      sql.query("DELETE FROM aidex_preview.auth_budget WHERE scope IN (SELECT 'goals:'||id::text FROM aidex_preview.accounts WHERE email IN ($1,$2))",[$a,$b]),
      sql.query("DELETE FROM aidex_preview.accounts WHERE email IN ($1,$2)",[$a,$b]),
      sql.query("DELETE FROM aidex_preview.invites WHERE email IN ($1,$2)",[$a,$b]),
      sql.query("DELETE FROM aidex_preview.auth_budget WHERE scope IN ($1,$2)",emails.map(email=>"invite:"+createHash("sha256").update(email).digest("hex"))),
    ]);
  }
  console.log("Staging Neon smoke passed; only synthetic fixtures were created and removed.");
}

run().catch(error=>{
  console.error("Staging Neon smoke failed. Check build, environment, grant and fixture cleanup state.");
  if(error?.name==="AssertionError") console.error("Failed checkpoint:", String(error.message).split("\n")[0]);
  process.exitCode=1;
});
