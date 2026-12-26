#!/usr/bin/env node
/**
 * Rerunnable local verification: PostgREST HTTP + Hono API using REAL Supabase local JWTs (no mock verifier).
 * Requires: local Supabase running (GoTrue+Postgres), docker image for PostgREST available.
 * Usage:
 *   SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_ANON_KEY=... SUPABASE_JWT_SECRET=... \
 *   DATABASE_ADMIN_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres \
 *   node apps/api/src/scripts/verify-local-supabase-realjwt.mjs
 * Notes: creates/drops a temp DB (name prefixed tandausaha_realjwt_). Does NOT touch production.
 */
import pg from 'pg';
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';

const env = process.env;
const SUPABASE_URL = env.SUPABASE_URL;
const ANON = env.SUPABASE_ANON_KEY;
const JWT_SECRET = env.SUPABASE_JWT_SECRET;
const ADMIN_DB = env.DATABASE_ADMIN_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
if (!SUPABASE_URL || !ANON || !JWT_SECRET) {
  console.error('Missing SUPABASE_URL/SUPABASE_ANON_KEY/SUPABASE_JWT_SECRET (local only).');
  process.exit(2);
}
const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../../..');
const ts = Date.now();
const dbName = `tandausaha_realjwt_${ts}`;
const dbUrl = ADMIN_DB.replace(/\/[^/]+$/, '/' + dbName);
const pgrPort = 54331;
const apiPort = 3197;

const results=[]; const ok=(name,cond,detail='')=>{results.push({name,pass:!!cond,detail}); console.log(`${cond?'PASS':'FAIL'} ${name}${detail?` :: ${detail}`:''}`);};
async function signup(email,password,name){ const r=await fetch(`${SUPABASE_URL}/auth/v1/signup`,{method:'POST',headers:{'Content-Type':'application/json','apikey':ANON},body:JSON.stringify({email,password,data:{name}})}); const j=await r.json().catch(()=>({})); if(!r.ok) throw new Error(`signup ${r.status}`); return j; }
async function login(email,password){ const r=await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`,{method:'POST',headers:{'Content-Type':'application/json','apikey':ANON},body:JSON.stringify({email,password})}); const j=await r.json().catch(()=>({})); if(!r.ok) throw new Error(`login ${r.status}`); return j.access_token; }
function decode(jwt){ return JSON.parse(Buffer.from(jwt.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'),'base64').toString('utf8')); }
async function sql(url,q,p=[]){ const c=new pg.Client({connectionString:url}); await c.connect(); try{return await c.query(q,p);} finally{await c.end();} }
async function httpJson(method,url,{token,body,prefer}={}){ const headers={'Accept':'application/json'}; if(token) headers['Authorization']=`Bearer ${token}`; if(body) headers['Content-Type']='application/json'; if(prefer) headers['Prefer']=prefer; const r=await fetch(url,{method,headers,body:body?JSON.stringify(body):undefined}); const text=await r.text(); let json; try{json=JSON.parse(text);}catch{json=text;} return {status:r.status,json,text}; }
function wait(ms){ return new Promise(r=>setTimeout(r,ms)); }

let pgrName=null; let apiProc=null;
async function cleanup(){
  if(apiProc){ try{apiProc.kill('SIGTERM');}catch{} }
  if(pgrName){ spawnSync('docker',['rm','-f',pgrName],{stdio:'ignore'}); }
  try{ await sql(ADMIN_DB,`DROP DATABASE IF EXISTS ${dbName}`); }catch{}
}

try {
  await sql(ADMIN_DB,`CREATE DATABASE ${dbName}`);
  await sql(dbUrl,`CREATE SCHEMA IF NOT EXISTS auth; CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $function$ select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $function$;`);
  const mig=spawnSync('bunx',['tsx','--env-file=/dev/null','src/db/migrate.ts','up'],{cwd:path.join(repo,'apps/api'),env:{...process.env,DATABASE_URL:dbUrl,DATABASE_SSL:'false'},encoding:'utf8',timeout:120000});
  if(mig.status!==0){ console.error(mig.stdout); console.error(mig.stderr); throw new Error('migrate failed'); }

  const pw='TandaUsahaTest!12345';
  const ownerEmail=`owner-${ts}@example.test`; const otherEmail=`other-${ts}@example.test`; const adminEmail=`admin-${ts}@example.test`; const memberEmail=`member-${ts}@example.test`;
  await signup(ownerEmail,pw,'Owner'); await signup(otherEmail,pw,'Other'); await signup(adminEmail,pw,'Admin'); await signup(memberEmail,pw,'Member');
  const ownerToken=await login(ownerEmail,pw); const otherToken=await login(otherEmail,pw); const adminToken=await login(adminEmail,pw); const memberToken=await login(memberEmail,pw);
  const subOwner=decode(ownerToken).sub; const subOther=decode(otherToken).sub; const subAdmin=decode(adminToken).sub; const subMember=decode(memberToken).sub;

  // seed
  const c=new pg.Client({connectionString:dbUrl}); await c.connect();
  const q=(s,p)=>c.query(s,p);
  const uOwner=(await q(`INSERT INTO users (email,name,password_hash,email_verified_at,is_platform_admin,supabase_user_id,auth_provider) VALUES ($1,'Owner',NULL,now(),false,$2,'supabase') RETURNING id`,[ownerEmail,subOwner])).rows[0].id;
  const uOther=(await q(`INSERT INTO users (email,name,password_hash,email_verified_at,is_platform_admin,supabase_user_id,auth_provider) VALUES ($1,'Other',NULL,now(),false,$2,'supabase') RETURNING id`,[otherEmail,subOther])).rows[0].id;
  const uAdmin=(await q(`INSERT INTO users (email,name,password_hash,email_verified_at,is_platform_admin,supabase_user_id,auth_provider) VALUES ($1,'Admin',NULL,now(),true,$2,'supabase') RETURNING id`,[adminEmail,subAdmin])).rows[0].id;
  const uMember=(await q(`INSERT INTO users (email,name,password_hash,email_verified_at,is_platform_admin,supabase_user_id,auth_provider) VALUES ($1,'Member',NULL,now(),false,$2,'supabase') RETURNING id`,[memberEmail,subMember])).rows[0].id;
  const wsA=(await q(`INSERT INTO workspaces (name,plan_id,created_by) VALUES ('WS A','free',$1) RETURNING id`,[uOwner])).rows[0].id;
  const wsB=(await q(`INSERT INTO workspaces (name,plan_id,created_by) VALUES ('WS B','free',$1) RETURNING id`,[uOther])).rows[0].id;
  await q(`INSERT INTO workspace_memberships (workspace_id,user_id,role) VALUES ($1,$2,'owner'),($3,$4,'owner'),($1,$5,'member')`,[wsA,uOwner,wsB,uOther,uMember]);
  const pA=(await q(`INSERT INTO business_profiles (workspace_id,name,slug,description,category,location,whatsapp,phone,email,website,instagram,facebook,tiktok,is_published,verification_badge,claim_status,source_kind) VALUES ($1,'Profil A','profil-a','d','jasa','Jakarta','081','021','a@b.com','https://ex.com','i','f','t',true,'self_declared','claimed','self_registered') RETURNING id`,[wsA])).rows[0].id;
  const pB=(await q(`INSERT INTO business_profiles (workspace_id,name,slug,description,category,location,whatsapp,phone,email,website,instagram,facebook,tiktok,is_published,verification_badge,claim_status,source_kind) VALUES ($1,'Profil B','profil-b','d','jasa','Bandung','081','021','b@b.com','https://ex.com','i','f','t',true,'self_declared','claimed','self_registered') RETURNING id`,[wsB])).rows[0].id;
  await q(`INSERT INTO business_profiles (workspace_id,name,slug,description,category,location,whatsapp,phone,email,website,instagram,facebook,tiktok,is_published,verification_badge,claim_status,source_kind,directory_hidden_at,directory_hidden_reason)
    VALUES ($1,'Profil Hidden','profil-hidden','d','jasa','Jakarta','081','021','h@b.com','https://ex.com','i','f','t',true,'self_declared','claimed','self_registered',now(),'moderation')`,[(await q(`INSERT INTO workspaces (name,plan_id,created_by) VALUES ('WS H','free',$1) RETURNING id`,[uOwner])).rows[0].id]);
  await q(`INSERT INTO catalog_items (workspace_id,name,description,price_minor,is_active,sort_order) VALUES ($1,'Jasa A','d',1000,true,0)`,[wsA]);
  await q(`INSERT INTO customers (workspace_id,name,phone,email,address,notes) VALUES ($1,'Cust A','081','c@x.com','addr','n')`,[wsA]);
  const inv=(await q(`INSERT INTO invoices (workspace_id,invoice_number,status,customer_name,customer_email,customer_address,issue_date,due_date,currency,subtotal_minor,discount_minor,tax_percent,tax_minor,total_minor,amount_paid_minor,notes) VALUES ($1,'INV-A','draft','Cust A','c@x.com','addr','2026-01-01','2026-01-10','IDR',1000,0,0,0,1000,0,'n') RETURNING id`,[wsA])).rows[0].id;
  await c.end();

  // --- PostgREST HTTP (real JWT) ---
  pgrName=`tandausaha-pgr-${ts}`;
  spawnSync('docker',['rm','-f',pgrName],{stdio:'ignore'});
  const pgr=spawnSync('docker',['run','-d','--name',pgrName,'--network','host','-e',`PGRST_DB_URI=${dbUrl}`,'-e','PGRST_DB_SCHEMAS=public','-e','PGRST_DB_ANON_ROLE=anon','-e',`PGRST_JWT_SECRET=${JWT_SECRET}`,'-e',`PGRST_SERVER_PORT=${pgrPort}`,'public.ecr.aws/supabase/postgrest:v16.8'],{encoding:'utf8'});
  if(pgr.status!==0) throw new Error('postgrest start failed');
  await wait(2000);
  const pgrBase=`http://127.0.0.1:${pgrPort}`;
  const anonStar=await httpJson('GET',`${pgrBase}/business_profiles?select=*`);
  ok('PostgREST anon select=* denied (column-limited)', anonStar.status>=400, `status=${anonStar.status}`);
  const anonSafe=await httpJson('GET',`${pgrBase}/business_profiles?select=slug,name,claim_status`);
  ok('PostgREST anon safe columns 200', anonSafe.status===200 && Array.isArray(anonSafe.json) && anonSafe.json.some(r=>r.slug==='profil-a') && !anonSafe.json.some(r=>r.slug==='profil-hidden'), `status=${anonSafe.status}`);
  const anonInternal=await httpJson('GET',`${pgrBase}/business_profiles?select=slug,workspace_id,import_batch_id`);
  ok('PostgREST anon internal columns denied', anonInternal.status>=400, `status=${anonInternal.status}`);
  for(const t of ['users','sessions','customers','invoices','business_claim_requests','verification_documents','webhook_events']){
    const r=await httpJson('GET',`${pgrBase}/${t}?select=*`);
    ok(`PostgREST anon cannot read ${t}`, r.status>=400 || (r.status===200 && Array.isArray(r.json) && r.json.length===0), `status=${r.status}`);
  }
  const authWrite=await httpJson('POST',`${pgrBase}/business_claim_requests`,{token:otherToken,body:{business_profile_id:pA,workspace_id:wsA,requester_user_id:uOther,status:'pending',requester_name:'x',requester_role:'owner',requester_email:'x@x.com',requester_phone:'0812',proof_method:'social_dm',proof_note:'x'}});
  ok('PostgREST auth cannot insert claim directly', authWrite.status>=400, `status=${authWrite.status}`);

  // --- API real JWT (no mock verifier) ---
  apiProc=spawn('bunx',['tsx','--env-file=/dev/null','src/index.ts'],{cwd:path.join(repo,'apps/api'),env:{...process.env,DATABASE_URL:dbUrl,DATABASE_SSL:'false',API_PORT:String(apiPort),NODE_ENV:'development',SUPABASE_URL,SUPABASE_ANON_KEY:ANON,SUPABASE_JWT_SECRET:JWT_SECRET},stdio:'ignore'});
  await wait(3500);
  const api=`http://127.0.0.1:${apiPort}`;
  const noTok=await httpJson('GET',`${api}/api/workspaces`);
  ok('API rejects missing token', noTok.status===401, `status=${noTok.status}`);
  const badTok=await httpJson('GET',`${api}/api/workspaces`,{token:'bad.jwt.token'});
  ok('API rejects invalid token', badTok.status===401, `status=${badTok.status}`);
  const ownerWs=await httpJson('GET',`${api}/api/workspaces`,{token:ownerToken});
  const ownerIds=(ownerWs.json?.data||[]).map(w=>w.id||w.workspaceId); ok('API real JWT owner lists own workspaces', ownerWs.status===200 && ownerIds.includes(wsA) && !ownerIds.includes(wsB), `status=${ownerWs.status} count=${ownerIds.length}`);
  const otherWs=await httpJson('GET',`${api}/api/workspaces`,{token:otherToken});
  const otherIds=(otherWs.json?.data||[]).map(w=>w.id||w.workspaceId); ok('API real JWT other sees only own workspace', otherWs.status===200 && otherIds.includes(wsB) && !otherIds.includes(wsA), `status=${otherWs.status} count=${otherIds.length}`);
  // Correct route checks (previous ad-hoc used wrong path)
  const ownerBiz=await httpJson('GET',`${api}/api/workspaces/${wsA}/business`,{token:ownerToken});
  ok('API owner can GET /api/workspaces/:id/business (correct route)', ownerBiz.status===200, `status=${ownerBiz.status}`);
  const otherBiz=await httpJson('GET',`${api}/api/workspaces/${wsA}/business`,{token:otherToken});
  ok('API non-member cannot GET other workspace business', otherBiz.status===403 || otherBiz.status===404, `status=${otherBiz.status}`);
  const memberBiz=await httpJson('GET',`${api}/api/workspaces/${wsA}/business`,{token:memberToken});
  ok('API member can GET own workspace business', memberBiz.status===200, `status=${memberBiz.status}`);
  // invoices tenant isolation
  const ownerInv=await httpJson('GET',`${api}/api/workspaces/${wsA}/invoices`,{token:ownerToken});
  ok('API owner can list own invoices', ownerInv.status===200, `status=${ownerInv.status}`);
  const otherInv=await httpJson('GET',`${api}/api/workspaces/${wsA}/invoices`,{token:otherToken});
  ok('API other cannot list owner invoices', otherInv.status===403 || otherInv.status===404, `status=${otherInv.status}`);
  // admin
  const nonAdmin=await httpJson('GET',`${api}/api/admin/stats`,{token:otherToken});
  ok('API non-admin blocked from admin', nonAdmin.status===403, `status=${nonAdmin.status}`);
  const adm=await httpJson('GET',`${api}/api/admin/stats`,{token:adminToken});
  ok('API platform admin allowed', adm.status===200, `status=${adm.status}`);

  const passed=results.filter(r=>r.pass).length; const failed=results.filter(r=>!r.pass).length;
  console.log(`SUMMARY passed=${passed} failed=${failed} total=${results.length}`);
  if(failed) process.exit(1);
} finally {
  await cleanup();
}
