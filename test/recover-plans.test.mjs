import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { prepareRecovery,applyRecovery } from "../scripts/recover-plans.mjs";

const createdAt="2026-10-14T15:49:20.123Z";
const sourceGoal={ title:"Private plan", ownerId:"legacy-one", type:"individual", targetAmount:"9999902.09",
  installmentAmount:"602.07", status:"paused", createdAt, deadline:"2028-11-03", frequency:"weekly" };
const target="a7a0cb2d-7b21-4ff7-b96e-ae4450011bb4";
const other="b7a0cb2d-7b21-4ff7-b96e-ae4450011bb4";
const source={
  users:[{id:"legacy-one",email:"old-contact@example.test",passwordHash:"never-transferred",bmoniUserId:"fake-provider-ref"},
    {id:"u_default"},{id:"legacy-two"}],
  goals:[{...sourceGoal,id:"goal-one"},{...sourceGoal,id:"goal-two"},{...sourceGoal,id:"goal-three",ownerId:"u_default"},
    {...sourceGoal,id:"goal-four",virtualAccountNumber:"1234567890"},{...sourceGoal,id:"goal-five",targetAmount:"1.111"},
    {...sourceGoal,id:"goal-six",type:"group"}],
  members:[],contributions:[{goalId:"goal-two",amount:"22.10",bmoniReference:"never-transferred"}],
  withdrawalRequests:[],payouts:[],sessions:[{token:"never-transferred"}],
};
const plan={legacyGoalId:"goal-one",legacyOwnerId:"legacy-one",destinationAccountId:target,ownerProof:"independently-verified"};
const approved={source:"synthetic-export",plans:[plan]};
test("dry run is count-only, excludes demo, funds, bank-linked/group plans, malformed amounts",()=>{
  const data=prepareRecovery(source);
  assert.equal(data.report.eligiblePlans,1);
  assert.deepEqual(data.report.blocked,{duplicateOrInvalidId:0,ownerUnresolved:1,notPersonalPlan:1,bankingOrFinancialHistory:2,malformedGoal:1});
  assert.deepEqual(data.rows,[]);
  assert.doesNotMatch(JSON.stringify(data),/old-contact|Private plan|never-transferred|1234567890/);
  assert.throws(()=>prepareRecovery(source,{...approved,plans:[{...plan,ownerProof:"unverified"}]}));
  assert.throws(()=>prepareRecovery(source,{...approved,plans:[{...plan,legacyGoalId:"goal-two"}]}));
  assert.throws(()=>prepareRecovery(source,{...approved,plans:[{...plan,legacyOwnerId:"legacy-two"}]}));
  assert.throws(()=>prepareRecovery({...source,contributions:[{amount:"9"}]}));
});
test("PostgreSQL import keeps exact values, never rewrites edited plans, rejects missing ownership",async()=>{
  const {PGlite} = await import(process.env.AIDEX_PGLITE_MODULE || "@electric-sql/pglite");
  const db=new PGlite();
  try {
    await db.exec(await readFile(new URL("../drizzle/0001_isolated_fallback.sql",import.meta.url),"utf8"));
    const sql=(statement, params)=>db.query(statement,params).then(r=>r.rows);
    await sql("INSERT INTO aidex_preview.accounts(id,name,email,password_hash) VALUES($1,'Sample','new@example.test','fixture-only')",[target]);
    const {rows}=prepareRecovery(source,approved);
    assert.deepEqual(Object.keys(rows[0]).sort(),["id","owner_id","title","target_amount","deadline","frequency","installment_amount","emoji","status","created_at"].sort());
    assert.equal((await applyRecovery(sql,rows)).inserted,1);
    const [record]=await sql("SELECT owner_id,target_amount,installment_amount,status FROM aidex_preview.goals");
    assert.deepEqual(record,{owner_id:target,target_amount:"9999902.09",installment_amount:"602.07",status:"paused"});
    await sql("UPDATE aidex_preview.goals SET title='Edited by owner'");
    assert.equal((await applyRecovery(sql,rows)).inserted,0);
    assert.equal((await sql("SELECT title FROM aidex_preview.goals"))[0].title,"Edited by owner");
    await assert.rejects(applyRecovery(sql,[{...rows[0],owner_id:other}]));
    assert.equal((await sql("SELECT count(*)::int AS count FROM aidex_preview.sessions"))[0].count,0);
  } finally { await db.close(); }
});
