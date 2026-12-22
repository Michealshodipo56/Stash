// Preview-only synthetic hosted smoke. Never run against production.
import {spawn} from 'node:child_process'; import {randomBytes,randomUUID} from 'node:crypto'; import {once} from 'node:events'; import {setTimeout as sleep} from 'node:timers/promises'; import {neon} from '@neondatabase/serverless';
let stage='guard',proc,sql; const ids=[];const good=(v)=>{if(!v)throw new Error('assertion')}; const origin=process.env.AIDEX_FALLBACK_ORIGIN,db=process.env.AIDEX_FALLBACK_DATABASE_URL; const port=31872;
const req=async(path,method='GET',data,cookie)=>{const r=await fetch('http://127.0.0.1:'+port+path,{method,redirect:'manual',headers:{origin,...(cookie?{cookie}:{}),...(data?{'content-type':'application/json'}:{})},...(data?{body:JSON.stringify(data)}:{}),signal:AbortSignal.timeout(10000)});return [r.status,await r.json().catch(()=>null),r.headers.get('set-cookie')];};
const make=async()=>{const fixture={name:'Aidex QA',email:'aidex-qa-'+randomUUID()+'@example.test',password:randomBytes(24).toString('hex')};const [status,v,raw]=await req('/api/auth/signup','POST',fixture);good(status===201&&v?.user?.id&&raw?.includes('HttpOnly')&&raw.includes('Secure'));ids.push(v.user.id);return {id:v.user.id,email:fixture.email,password:fixture.password,c:raw.split(';')[0]};};
try{
const parsed=new URL(db);good(process.env.VERCEL_ENV==='preview'&&process.env.AIDEX_FALLBACK_MODE==='isolated-preview'&&parsed.pathname==='/aidex_fallback'&&parsed.username==='aidex_qa_app'&&new URL(origin).protocol==='https:');
sql=neon(db);stage='server';proc=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p',String(port)],{stdio:'ignore',env:{...process.env,AIDEX_FALLBACK_SIGNUP:'enabled'}});
let health=null;for(let i=0;i<36;i++){health=await req('/api/health').catch(()=>null);if(health?.[0]===200)break;if(proc.exitCode!==null)break;await sleep(300);}
good(health?.[1]?.accountsReady===true&&health?.[1]?.paymentsReady===false);
stage='signup';const a=await make(),b=await make();stage='login';const login=await req('/api/auth/login','POST',{phoneOrEmail:a.email,password:a.password});good(login[0]===200&&login[2]);const c=login[2].split(';')[0];
stage='create-goal';const g=await req('/api/goals','POST',{title:'Synthetic QA goal',targetAmount:1200,deadline:'2032-03-12',frequency:'monthly',type:'individual'},c);good(g[0]===201&&g[1]?.goal?.id);
stage='isolation';const path='/api/goals/'+g[1].goal.id;good((await req(path,'GET',null,b.c))[0]===404&&(await req(path,'GET',null,c))[0]===200);
stage='logout-payment';good((await req('/api/payouts','GET',null,c))[0]===503&&(await req('/api/auth/logout','POST',null,c))[0]===200&&(await req('/api/auth/session','GET',null,c))[1]?.user===null);
console.log('Aidex QA PASS: hosted Neon signup, login, goal isolation, logout, payments blocked');
}catch(e){console.log('Aidex QA FAIL at '+stage+' ('+(e?.cause?.code||e?.name||'error')+')');process.exitCode=1}
finally{if(proc?.exitCode===null){proc.kill();await once(proc,'exit');}if(sql&&ids.length){try{await sql.query('DELETE FROM aidex_preview.goals WHERE owner_id=ANY($1::uuid[])',[ids]);await sql.query('DELETE FROM aidex_preview.accounts WHERE id=ANY($1::uuid[])',[ids]);}catch{process.exitCode=1}}}
