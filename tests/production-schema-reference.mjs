import {execFile,spawn} from 'node:child_process'
import {promisify} from 'node:util'
import {mkdtemp,readFile,writeFile,mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createServer} from 'node:net'
import assert from 'node:assert/strict'
import {migrations,baselineMigrations,sqlSha256} from '../scripts/production-preflight.mjs'
import {compareSchema} from '../scripts/schema-drift.mjs'

// Seul ce générateur écrit dans son cluster jetable ; le comparateur reste hors ligne.
const exec=promisify(execFile),root=fileURLToPath(new URL('../',import.meta.url))
const bin=process.env.CATALOGUE_TEST_PG_BIN??(process.platform==='win32'?'C:/Program Files/PostgreSQL/18/bin':'')
const tool=name=>bin?join(bin,name+(process.platform==='win32'?'.exe':'')):name
const directory=await mkdtemp(join(tmpdir(),'chibasko-schema-reference-')),data=join(directory,'data')
const socket=createServer();await new Promise(resolve=>socket.listen(0,'127.0.0.1',resolve))
const port=socket.address().port;await new Promise(resolve=>socket.close(resolve))
const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.toUpperCase().startsWith('PG')))
env.PGCLIENTENCODING='UTF8'
const run=(name,args)=>name!=='pg_ctl'?exec(tool(name),args,{env,timeout:60000,maxBuffer:8*1024*1024}):new Promise((resolve,reject)=>{
 const child=spawn(tool(name),args,{env,stdio:'ignore',windowsHide:true})
 child.once('error',reject);child.once('exit',code=>code===0?resolve():reject(Error('disposable_cluster_failed')))
})
let started=false
try {
 await run('initdb',['-D',data,'-U','postgres','--auth=trust','--encoding=UTF8','--no-locale'])
 await run('pg_ctl',['-D',data,'-l',join(directory,'postgres.log'),'-o',`-h 127.0.0.1 -p ${port}`,'-w','start']);started=true
 const args=['-X','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p',String(port),'-U','postgres','-d','postgres']
 const query=sql=>run('psql',[...args,'-qAtc',sql])
 await run('psql',[...args,'-f',join(root,'tests/production-schema-base.sql')])
 const baseline=[]
 for(const name of baselineMigrations) {
  const file=join(root,'supabase/migrations',name)
  if(name==='20260505_profiles_reactions_and_xp.sql') {
   // Le changement historique du type de retour ne peut pas être rejoué tel quel.
   // La fixture vérifie ce défaut avant de reconstruire le contrat final connu.
   await assert.rejects(run('psql',[...args,'--single-transaction','-f',file]),error=>/return type|type de retour/i.test(error.stderr))
   await query('drop function public.get_game_public_stats()')
  }
  await run('psql',[...args,'-f',file])
  baseline.push({name,sha256:sqlSha256(await readFile(file))})
 }
 const moderationHistory=async()=>{
  const state={}
  for(const table of ['moderation_cases','moderation_events','moderation_subjects','moderation_measures','moderation_appeals','moderation_mail','moderation_measure_mail','moderation_receipts','moderation_facts','moderation_fact_events','moderation_warning_withdrawals'])
   state[table]=(await query(`select count(*)||':'||md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'[]')) from public.${table} r`)).stdout.trim()
  return state
 }
 let savedModerationHistory
 const snapshot=async()=>JSON.parse((await run('psql',[...args,'-f',join(root,'docs/sql/production-schema-snapshot.sql')])).stdout)
 const base=await snapshot(),snapshots=[base],reference={format:1,policyFormat:1,baselineMigrations:baseline,prerequisites:base.prerequisites,
  snapshotSha256:sqlSha256(await readFile(join(root,'docs/sql/production-schema-snapshot.sql'))),
  migrations:[],stages:[base.objects]}
 await assert.rejects(run('psql',[...args,'-f',join(root,'supabase/migrations/20261029000200_profile_privacy.sql')]),error=>/profile_public_projection_required/.test(error.stderr));
 assert.deepEqual(await snapshot(),base,'Une fermeture prématurée ne modifie aucun privilège');
 for(const name of migrations) {
  if(name==='20261203000100_creator_zip_only.sql'){
   if(process.argv.includes('--focus-admin-game-deletion')){
    const {setupFourDraftsFixture}=await import('./delete-four-drafts-db.mjs')
    await setupFourDraftsFixture(async sql=>(await query(sql)).stdout.trim())
   }
   // Les anciennes écritures ne servent qu’à qualifier l’historique avant fermeture.
   for(const file of ['external-game-publication-db.sql','external-developer-submission-db.sql'])await run('psql',[...args,'-f',join(root,'tests',file)])
   if(process.argv.includes('--focus-external-publication')){
  const fixture=await readFile(join(root,'tests/external-game-publication-db.sql'),'utf8')
  await query(fixture.split('do $')[0]+'commit;')
  const actor='ef400000-0000-4000-8000-000000000001',revision='ef400000-0000-4000-8000-000000000005'
  const review=(action,tail='')=>query("set role service_role;select public.distribution_external_review('"+actor+"','"+revision+"','"+action+"'"+tail+")")
  for(const [action,tail] of [['approve',",null,'https://play.example.com',true"],['publish','']]){
    const races=await Promise.allSettled([review(action,tail),review(action,tail)])
    assert.equal(races.filter(result=>result.status==='fulfilled').length,1,JSON.stringify(races))
    assert.match(races.find(result=>result.status==='rejected').reason.stderr,/external_review_conflict/)
  }

   }
   await run('psql',[...args,'-f',join(root,'tests/creator-zip-history-setup.sql')])
  }
  let professionalHistory
  if(name==='20261124000100_developer_professional_email.sql'){
   await query("insert into auth.users(id,email,email_confirmed_at) values('eb240000-0000-4000-8000-000000000001','legacy-auth@example.test',now());insert into developer_contacts(user_id,first_name,last_name,contact_email,public_name) values('eb240000-0000-4000-8000-000000000001','Historical','Fixture','legacy-professional@example.test','Unchanged studio');insert into game_submissions(id,name_or_studio,email,game_title,demo_url,game_type,description) values('eb240000-0000-4000-8000-000000000002','Historical','legacy-professional@example.test','Historical game','https://example.test','web','Fixture');insert into game_submission_notifications(submission_id,event_key,contact_snapshot,message,sent_at,attempts) values('eb240000-0000-4000-8000-000000000002','internal','{}','{\"text\":\"internal frozen\"}',now(),1);insert into game_submission_notifications(id,submission_id,event_key,contact_snapshot,notification,message,lease_token,lease_until) values('eb240000-0000-4000-8000-000000000003','eb240000-0000-4000-8000-000000000002','review:historical','{}','{\"event\":\"correction\",\"recipient\":\"legacy-auth@example.test\"}','{\"text\":\"historical confidential frozen\"}',gen_random_uuid(),now()+interval '2 minutes')")
   professionalHistory=(await query("select md5(jsonb_agg(jsonb_build_array(id,submission_id,event_key,message,sent_at,attempts) order by id)::text) from game_submission_notifications where submission_id='eb240000-0000-4000-8000-000000000002'")).stdout.trim()
   await assert.rejects(run('psql',[...args,'-f',join(root,'supabase/migrations',name)]),error=>/developer_email_lease_active/.test(error.stderr))
   assert.equal((await query("select not exists(select 1 from information_schema.columns where table_schema='public' and table_name='developer_contacts' and column_name='email_revision')")).stdout.trim(),'t','Une migration refusée est intégralement annulée')
   await query("update game_submission_notifications set lease_token=null,lease_until=null where id='eb240000-0000-4000-8000-000000000003'")
  }
  if(name==='20261123000200_developer_email_events.sql'){
   // Supabase ne donne pas de SELECT Auth au rôle applicatif, même avec BYPASSRLS.
   await query('revoke all on auth.users from public,anon,authenticated,service_role')
   await query("insert into public.game_submissions(id,name_or_studio,email,game_title,demo_url,game_type,description) values('eb230000-0000-4000-8000-000000000001','Historique','historical@example.test','Notification historique','https://example.test','web','Fixture');insert into public.game_submission_notifications(submission_id,contact_snapshot,message,sent_at,attempts) values('eb230000-0000-4000-8000-000000000001','{}','{\"from\":\"ancienne@example.test\",\"to\":[\"historical@example.test\"],\"text\":\"Payload fixe\"}',now(),1)")
  }
  if(name==='20261110000100_faq_ordering.sql')await query("insert into faq_entries(question,answer,sort_order,is_published) values('FAQ doublon A','[uBlock Origin](https://github.com/gorhill/uBlock#installation)',1,true),('FAQ doublon B','Reponse preservee',1,false),('FAQ zero','Derniere reponse',0,true)")
  const faqBefore=name==='20261110000100_faq_ordering.sql'?(await query("select md5(coalesce(string_agg((to_jsonb(f)-'sort_order')::text,',' order by id),'')) from faq_entries f")).stdout:null
  const googleBefore=name==='20261109000100_google_profile_initialization.sql'?(await query("select md5(coalesce(string_agg(to_jsonb(p)::text,',' order by id),'')) from profiles p")).stdout:null
  const compatibilityBefore=name==='20261108000100_game_device_compatibility.sql'?(await query("select md5(coalesce(string_agg(id::text||coalesce(mobile_compatible,'<null>'),',' order by id),'')) from games")).stdout:null
  if(name==='20261029000200_profile_privacy.sql') {
   await query('grant select(display_name) on public.profiles to anon');
   await run('psql',[...args,'-f',join(root,'docs/sql/profile-privacy-preflight.sql')]);
  }
  if(name==='20261024000100_account_deletion.sql')await run('psql',[...args,'-f',join(root,'tests/account-lifecycle-db.sql')])
  const file=join(root,'supabase/migrations',name)
  if(name==='20261028000100_public_usernames.sql'){
   const first='fc200000-0000-4000-8000-000000000001',second='fc200000-0000-4000-8000-000000000002'
   await query(`insert into auth.users(id,email) values('${first}','username-preflight-a@example.test'),('${second}','username-preflight-b@example.test');update public.profiles set username='nom invalide' where id='${first}'`)
   await assert.rejects(run('psql',[...args,'-f',file]),error=>/public_username_preflight_invalid/.test(error.stderr))
   await query(`update public.profiles set username='Pseudo-Migre' where id='${first}';update public.profiles set username='pseudo-migre' where id='${second}'`)
   await assert.rejects(run('psql',[...args,'-f',file]),error=>/public_username_preflight_collision/.test(error.stderr))
   await query(`update public.profiles set username='migration-second' where id='${second}'`)
  }
  if(name==='20261101000100_social_notifications.sql')await query("insert into auth.users(id,email) values('fa410000-0000-4000-8000-000000000001','historical-a@example.test'),('fa410000-0000-4000-8000-000000000002','historical-b@example.test');insert into public.social_relationships(user_low,user_high,requester,state) values('fa410000-0000-4000-8000-000000000001','fa410000-0000-4000-8000-000000000002','fa410000-0000-4000-8000-000000000001','pending')")
  if(name==='20261106000100_moderation_facts_appeals.sql'){
   await query("insert into auth.users(id,email,raw_user_meta_data) values('fa960000-0000-4000-8000-000000000001','historical-admin@example.test','{\"username\":\"historical-admin\"}'),('fa960000-0000-4000-8000-000000000002','historical-player@example.test','{\"username\":\"historical-player\"}');insert into admin_users(user_id) values('fa960000-0000-4000-8000-000000000001');update moderation_measure_scope set mode='general'")
   await query(`set role service_role;select distribution_moderation_measure('fa960000-0000-4000-8000-000000000001','{"kind":"player","target":"fa960000-0000-4000-8000-000000000002","action":"warn","version":0,"operationId":"fa960000-0000-4000-8000-000000000003","reason":"Avertissement historique avant structuration des faits.","note":"","retentionDays":30}')`)
   await query(`set role authenticated;set request.jwt.claim.sub='fa960000-0000-4000-8000-000000000002';select moderation_appeal('fa960000-0000-4000-8000-000000000004','fa960000-0000-4000-8000-000000000003','Reexamen historique avant installation de la nouvelle migration.')`)
   await query(`set role service_role;select distribution_moderation_appeals('fa960000-0000-4000-8000-000000000001','{"id":"fa960000-0000-4000-8000-000000000004","version":1,"state":"accepted","decision":"Recours historique accepte sans retrait automatique.","lift":false}')`)
  }
  if(name==='20261107000100_remove_moderation_qualification.sql'){
   await query("update moderation_measure_scope set mode='qualification';insert into moderation_qualification_targets(user_id) values('fa960000-0000-4000-8000-000000000002')")
   await query(`set role service_role;select distribution_moderation_measure('fa960000-0000-4000-8000-000000000001','{"kind":"player","target":"fa960000-0000-4000-8000-000000000002","action":"ban","version":1,"operationId":"fa960000-0000-4000-8000-000000000005","reason":"Restriction historique conservee apres retrait du perimetre.","note":"Note interne historique.","retentionDays":30,"factsKey":"historical-incident-two","factsSummary":"Faits distincts verifies avant le nettoyage du perimetre de test."}')`)
   savedModerationHistory=await moderationHistory()
   // Une dépendance imprévue doit annuler aussi le remplacement de la RPC.
   const before=await snapshot()
   await query('alter table public.moderation_measures disable trigger moderation_measure_fact_guard')
   await assert.rejects(run('psql',[...args,'-f',file]),error=>/moderation_facts_required/.test(error.stderr))
   await query('alter table public.moderation_measures enable trigger moderation_measure_fact_guard')
   assert.deepEqual(await snapshot(),before)
   await query(`create function public.fixture_legacy_scope_dependency() returns bigint language plpgsql set search_path='' as $$declare total bigint;begin select count(*) into total from public.moderation_measure_scope;return total;end$$`)
   await assert.rejects(run('psql',[...args,'-f',file]),error=>/moderation_qualification_dependency/.test(error.stderr))
   await query('drop function public.fixture_legacy_scope_dependency()')
   assert.deepEqual(await snapshot(),before)
   await query('create view public.fixture_scope_dependency as select id from public.moderation_measure_scope')
   await assert.rejects(run('psql',[...args,'-f',file]),error=>/depend|dépend/i.test(error.stderr))
   await query('drop view public.fixture_scope_dependency')
   assert.deepEqual(await snapshot(),before,'La migration interrompue conserve le contrat précédent')
  }
  await run('psql',[...args,'-f',file])
  if(name==='20261123000200_developer_email_events.sql'){
   assert.equal((await query("select count(*) from public.game_submission_notifications where submission_id='eb230000-0000-4000-8000-000000000001' and id=submission_id and event_key='internal' and notification is null and sent_at is not null and attempts=1 and message='{\"from\":\"ancienne@example.test\",\"to\":[\"historical@example.test\"],\"text\":\"Payload fixe\"}'::jsonb")).stdout.trim(),'1','Une notification acquittée conserve identité, corps et statut')
   assert.equal((await query("select count(*) from public.game_submission_notifications where submission_id='eb230000-0000-4000-8000-000000000001'")).stdout.trim(),'1','Aucune notification historique supplémentaire')
   await query("delete from public.game_submissions where id='eb230000-0000-4000-8000-000000000001'")
  }
  if(name==='20261107000100_remove_moderation_qualification.sql'){
   assert.equal((await query("select to_regclass('public.moderation_measure_scope') is null and to_regclass('public.moderation_qualification_targets') is null")).stdout.trim(),'t')
   assert.deepEqual(await moderationHistory(),savedModerationHistory,'Les historiques et notifications préexistants sont inchangés')
   assert.equal((await query("set role service_role;select distribution_account_access('fa960000-0000-4000-8000-000000000002')")).stdout.trim(),'f','Une restriction préexistante reste applicable')
   assert.equal((await query("select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosrc ~ 'moderation_measure_scope|moderation_qualification_targets'")).stdout.trim(),'0')
   await assert.rejects(run('psql',[...args,'-f',file]))
   assert.deepEqual(await moderationHistory(),savedModerationHistory,'Une réapplication refusée ne change pas les données')
   await query("update moderation_measure_mail set state='sent' where measure_id='fa960000-0000-4000-8000-000000000005'")
  }
  if(name==='20261106000100_moderation_facts_appeals.sql'){
   assert.equal((await query("select f.state||':'||coalesce(a.effect,'historique') from moderation_measures m join moderation_facts f on f.id=m.fact_id join moderation_appeals a on a.measure=m.id where m.id='fa960000-0000-4000-8000-000000000003'")).stdout.trim(),'closed:historique')
   assert.equal((await query("select count(*) from moderation_warning_withdrawals")).stdout.trim(),'0','Un recours accepte ancien ne retire pas retroactivement un avertissement')
   assert.equal((await query("select count(*) from moderation_measure_mail")).stdout.trim(),'3','La migration ne produit aucune nouvelle notification historique')
   await query("update moderation_measure_mail set state='sent';update moderation_measure_scope set mode='disabled'")
  }
  if(name==='20261101000100_social_notifications.sql'){
   assert.equal((await query('select count(*) from public.social_notifications')).stdout.trim(),'0','Les demandes historiques ne créent aucun nouvel événement');
   await query("delete from public.profiles where id::text like 'fa410000-%'");
  }
  if(name==='20261029000100_profile_public_projection.sql'){
   assert.equal((await query("select has_table_privilege('anon','public.profiles','SELECT') and has_table_privilege('anon','public.public_profiles','SELECT')")).stdout.trim(),'t','La phase additive préserve les anciens consommateurs jusqu’au déploiement applicatif');
  }
  if(name==='20261028000100_public_usernames.sql'){
   assert.equal((await query("select username from public.profiles where id='fc200000-0000-4000-8000-000000000001'")).stdout.trim(),'pseudo-migre')
   await query("delete from public.profiles where id::text like 'fc200000-%'")
  }
  if(compatibilityBefore!==null)assert.equal((await query("select md5(coalesce(string_agg(id::text||coalesce(mobile_compatible,'<null>'),',' order by id),'')) from games")).stdout,compatibilityBefore,'Les classifications existantes restent intactes')
  if(faqBefore!==null)assert.equal((await query("select md5(coalesce(string_agg((to_jsonb(f)-'sort_order')::text,',' order by id),'')) from faq_entries f")).stdout,faqBefore,'Les identifiants, dates, réponses et statuts sont préservés')
  if(googleBefore!==null)assert.equal((await query("select md5(coalesce(string_agg(to_jsonb(p)::text,',' order by id),'')) from profiles p")).stdout,googleBefore,'Aucun profil existant modifié à la migration')
  reference.migrations.push({name,sha256:sqlSha256(await readFile(file))})
  if(name==='20261124000100_developer_professional_email.sql'){
   assert.equal((await query("select md5(jsonb_agg(jsonb_build_array(id,submission_id,event_key,message,sent_at,attempts) order by id)::text) from game_submission_notifications where submission_id='eb240000-0000-4000-8000-000000000002'")).stdout.trim(),professionalHistory,'Les corps, identités et acquittements historiques sont préservés')
   assert.equal((await query("select email_verified_at is null and contact_email='legacy-professional@example.test' and public_name='Unchanged studio' from developer_contacts where user_id='eb240000-0000-4000-8000-000000000001'")).stdout.trim(),'t','Aucun profil ancien implicitement confirmé ni réécrit')
   assert.equal((await query("select delivery_hold='legacy_recipient' and last_error='attention_required' from game_submission_notifications where id='eb240000-0000-4000-8000-000000000003'")).stdout.trim(),'t','Ancien destinataire Auth non réémis')
   await query("delete from game_submissions where id='eb240000-0000-4000-8000-000000000002'")
  }
  const state=await snapshot();snapshots.push(state);reference.stages.push(state.objects)
 }
 if(process.argv.includes('--focus-admin-game-deletion')){
  const {adminGameDeletionIntegration}=await import('./admin-game-deletion-db.mjs')
  await adminGameDeletionIntegration(async sql=>(await query(sql)).stdout.trim())
  if(process.argv.includes('--write'))await writeFile(join(root,'contracts/production-schema.v1.json'),JSON.stringify(reference)+'\n')
  else assert.deepEqual(JSON.parse(await readFile(join(root,'contracts/production-schema.v1.json'),'utf8')),reference)
  console.log('Admin deletion SQL PASS: exact target, external history, notifications, permissions, concurrency and retained public games/accounts. Disposable database only.')
 }else if(process.argv.includes('--focus-verified-publication')){
  const {verifiedPublicationIntegration}=await import('./verified-publication-db.mjs')
  await verifiedPublicationIntegration(async sql=>(await query(sql)).stdout.trim())
  if(process.argv.includes('--write'))await writeFile(join(root,'contracts/production-schema.v1.json'),JSON.stringify(reference)+'\n')
  else assert.deepEqual(JSON.parse(await readFile(join(root,'contracts/production-schema.v1.json'),'utf8')),reference)
  console.log('Verified publication SQL PASS: verified owners, historical assignments, first publication, concurrency and simulated durable delivery.')
 }else if(process.argv.includes('--focus-admin-game-assignment')){
  const {adminGameAssignmentIntegration}=await import('./admin-game-assignment-db.mjs')
  await adminGameAssignmentIntegration(async sql=>(await query(sql)).stdout.trim())
  if(process.argv.includes('--write'))await writeFile(join(root,'contracts/production-schema.v1.json'),JSON.stringify(reference)+'\n')
  else assert.deepEqual(JSON.parse(await readFile(join(root,'contracts/production-schema.v1.json'),'utf8')),reference)
  console.log('Admin game assignment SQL PASS: owners, permissions, history, atomicity and concurrent changes, disposable PostgreSQL only.')
 }else if(process.argv.includes('--focus-creator-zip')){
  await run('psql',[...args,'-f',join(root,'tests/creator-zip-only-db.sql')])
  if(process.argv.includes('--write'))await writeFile(join(root,'contracts/production-schema.v1.json'),JSON.stringify(reference)+'\n')
  else assert.deepEqual(JSON.parse(await readFile(join(root,'contracts/production-schema.v1.json'),'utf8')),reference)
  console.log('Creator ZIP SQL PASS: URL creation denied, history, private preview, admin catalogue and external launch preserved.')
 }else if(process.argv.includes('--focus-professional-email')){
  assert.equal(compareSchema(await snapshot(),reference).status,'PASS')
  const preflight=JSON.parse((await run('psql',[...args,'-qAt','-f',join(root,'docs/sql/developer-professional-email-preflight.sql')])).stdout.trim())
  assert.equal(preflight.workspace,true);assert.equal(preflight.email_events,true);assert.equal(preflight.already_applied,true)
  const postflight=JSON.parse((await run('psql',[...args,'-qAt','-f',join(root,'docs/sql/developer-professional-email-postflight.sql')])).stdout.trim())
  assert.equal(postflight.challenge_rls,true)
  for(const permission of postflight.permissions.filter(p=>p.role!=='service_role'))assert.deepEqual([permission.status_execute,permission.challenge_select,permission.proof_update],[false,false,false])
  assert.equal(postflight.guards.length,4)
  await run('psql',[...args,'-f',join(root,'tests/developer-professional-email-db.sql')])
  const {professionalEmailPipeline}=await import('./developer-professional-email-pipeline-db.mjs')
  await professionalEmailPipeline(async sql=>(await query(sql)).stdout.trim())
  if(process.argv.includes('--write'))await writeFile(join(root,'contracts/production-schema.v1.json'),JSON.stringify(reference)+'\n')
  else assert.deepEqual(JSON.parse(await readFile(join(root,'contracts/production-schema.v1.json'),'utf8')),reference)
  console.log('Professional email SQL PASS: independent confirmation, quotas, retries, privacy, immutable events and submission guards.')
 }else if(process.argv.includes('--focus-developer-workspace')){
  assert.equal(compareSchema(await snapshot(),reference).status,'PASS')
  for(const name of ['developer-workspace-db.sql','creator-zip-only-db.sql','maintenance-db.sql'])await run('psql',[...args,'-f',join(root,'tests',name)])
  const {developerEmailPipeline}=await import('./developer-email-pipeline-db.mjs')
  await developerEmailPipeline(async sql=>(await query(sql)).stdout.trim())
  if(process.argv.includes('--write'))await writeFile(join(root,'contracts/production-schema.v1.json'),JSON.stringify(reference)+'\n')
  else assert.deepEqual(JSON.parse(await readFile(join(root,'contracts/production-schema.v1.json'),'utf8')),reference)
  console.log('Developer workspace SQL PASS: ownership, statistics, correction, shared review queue, ZIP/URL lifecycle, immutable payloads, historical notifications and grants.')
 }else if(process.argv.includes('--focus-external-publication')){
  await run('psql',[...args,'-f',join(root,'tests/creator-zip-only-db.sql')])
  console.log('External historical review and creator ZIP closure SQL PASS')
 }else if(process.argv.includes('--focus-public-versions')){
  const {publicVersionBrowserIntegration}=await import('./public-version-browser-db.mjs')
  await publicVersionBrowserIntegration(async sql=>(await query(sql)).stdout.trim())
 }else if(process.argv.includes('--focus-public-origins')){
  const {publicOriginsIntegration}=await import('./public-origins-db.mjs')
  await publicOriginsIntegration(async sql=>(await query(sql)).stdout.trim())
  await run('psql',[...args,'-f',join(root,'scripts/sql/public-game-origins-preflight.sql')])
 }else{
 const final=await snapshot()
 await run('psql',[...args,'-f',join(root,'tests/developer-workspace-db.sql')])
 await run('psql',[...args,'-f',join(root,'tests/creator-zip-only-db.sql')])
 await assert.rejects(run('psql',[...args,'-f',join(root,'supabase/migrations/20261024000100_account_deletion.sql')]))
 assert.equal(compareSchema(base,reference).status,'MIGRATIONS_REQUIRED',JSON.stringify(compareSchema(base,reference).rows.filter(row=>row.status==='BLOCKING_DRIFT')))
 assert.equal(compareSchema(base,reference).rows.some(row=>row.status==='DIFFERENCE_EXPECTED'),true)
 const finalComparison=compareSchema(final,reference)
 assert.equal(finalComparison.status,'PASS',JSON.stringify(finalComparison.rows.filter(row=>row.status==='BLOCKING_DRIFT')))
 for(const [index,state] of snapshots.entries()) {
  const result=compareSchema(state,reference)
  assert.equal(result.status,index===migrations.length?'PASS':'MIGRATIONS_REQUIRED');assert.equal(result.matchedMigrationCount,index)
 }
 const {rlsDriftIntegration}=await import('./rls-drift-db.mjs')
 await rlsDriftIntegration(async sql=>(await query(sql)).stdout.trim(),snapshot,reference)
 await query('create role fixture_auditor nologin')
 for(const sql of ['alter table public.game_server_credentials disable row level security',
  'grant select on public.game_connection_tickets to authenticated',
  'grant execute on function public.distribution_cleanup_sessions() to public',
  'alter table public.game_versions add column unexpected text',
  'alter table public.game_versions disable trigger guard_game_version',
  'grant select on public.game_connection_tickets to fixture_auditor',
  'alter function public.distribution_cleanup_sessions() security definer',
  'drop index public.game_versions_game_status_idx',
  'alter table public.game_versions drop constraint game_versions_game_id_fkey']) {
  await query('begin;'+sql+';commit;')
  assert.equal(compareSchema(await snapshot(),reference).status,'BLOCKING_DRIFT',sql)
  if(sql.includes('disable row'))await query('alter table public.game_server_credentials enable row level security')
  if(sql.includes('grant select'))await query('revoke select on public.game_connection_tickets from authenticated')
  if(sql.includes('grant execute'))await query('revoke execute on function public.distribution_cleanup_sessions() from public')
  if(sql.includes('add column'))await query('alter table public.game_versions drop column unexpected')
  if(sql.includes('disable trigger'))await query('alter table public.game_versions enable trigger guard_game_version')
  if(sql.includes('to fixture_auditor'))await query('revoke select on public.game_connection_tickets from fixture_auditor')
  if(sql.includes('security definer'))await query('alter function public.distribution_cleanup_sessions() security invoker')
  if(sql.startsWith('drop index'))await query(reference.stages.at(-1)['index:game_versions_game_status_idx'].definition)
  if(sql.includes('drop constraint'))await query('alter table public.game_versions add constraint game_versions_game_id_fkey foreign key(game_id) references public.games(id) on delete restrict')
 }
 assert.equal(compareSchema(await snapshot(),reference).status,'PASS')
 for(const [change,restore] of [
  ['alter table storage.objects disable row level security','alter table storage.objects enable row level security'],
  ['alter policy chibasko_legacy_storage_no_insert on storage.objects with check(true)',"alter policy chibasko_legacy_storage_no_insert on storage.objects with check(bucket_id not in ('avatars','game-thumbnails'))"],
  ['alter table public.profiles disable row level security','alter table public.profiles enable row level security'],
  ['grant select(display_name) on public.profiles to anon','revoke select(display_name) on public.profiles from anon'],
  ['alter view public.public_profiles set (security_invoker=true)','alter view public.public_profiles set (security_invoker=false)'],
  ['grant update on public.public_profiles to authenticated','revoke update on public.public_profiles from authenticated'],
  ['grant select on public.developer_contacts to anon','revoke select on public.developer_contacts from anon'],
  ['alter table public.categories rename column name to missing_name','alter table public.categories rename column missing_name to name'],
  ['drop trigger initialize_submission_draft on public.game_developer_registrations',reference.stages.at(-1)['trigger:game_developer_registrations:initialize_submission_draft'].definition],
 ]) {
  await query(change)
  assert.equal(compareSchema(await snapshot(),reference).status,'BLOCKING_DRIFT',change)
  await query(restore)
 }
 const currentAdminSave=(await query("select pg_get_functiondef('public.admin_save_game(uuid,jsonb,uuid[],uuid,text)'::regprocedure)")).stdout
 await query('drop function public.admin_save_game(uuid,jsonb,uuid[],uuid,text)')
 assert.equal(compareSchema(await snapshot(),reference).status,'BLOCKING_DRIFT','RPC admin absente après migrations de cycle de vie')
 await query(currentAdminSave+";revoke all on function public.admin_save_game(uuid,jsonb,uuid[],uuid,text) from public,anon,authenticated;grant execute on function public.admin_save_game(uuid,jsonb,uuid[],uuid,text) to service_role;")
 assert.equal(compareSchema(await snapshot(),reference).status,'PASS')
 for(const role of ['anon','authenticated'])await assert.rejects(query(`set role ${role};select public.admin_save_game(null,'{}','{}')`),error=>/permission denied|permission refusée/i.test(error.stderr))
 await run('psql',[...args,'-f',join(root,'docs/sql/profile-privacy-preflight.sql')]);
 const preflight=await run('psql',[...args,'-f',join(root,'docs/sql/production-preflight.sql')])
 assert.match(preflight.stdout,/admin_save_game/)
 assert.match(preflight.stdout,/developer_contacts/)
 for(const name of ['catalogue_page','catalogue_home','catalogue_admin_users','catalogue_recent_history'])assert.match(preflight.stdout,new RegExp(name))
 if(!process.argv.includes('--focus-measures')){
 await run('psql',[...args,'-f',join(root,'tests/public-profile-directory-db.sql')])
 await run('psql',[...args,'-f',join(root,'tests/admin-profile-db.sql')])
 await run('psql',[...args,'-f',join(root,'tests/admin-console-db.sql')])
 await run('psql',[...args,'-f',join(root,'tests/public-usernames-db.sql')])
 await run('psql',[...args,'-f',join(root,'tests/profile-privacy-db.sql')])
 await run('psql',[...args,'-f',join(root,'tests/social-db.sql')])
 const {socialConcurrency}=await import('./social-concurrency.mjs')
 await socialConcurrency(async sql=>(await query(sql)).stdout.trim())
 const {publicUsernamesConcurrency}=await import('./public-usernames-concurrency.mjs')
 await publicUsernamesConcurrency(async sql=>(await query(sql)).stdout.trim())
 await run('psql',[...args,'-f',join(root,'tests/account-deletion-db.sql')])
 await run('psql',[...args,'-f',join(root,'tests/account-storage-db.sql')])
 await run('psql',[...args,'-f',join(root,'tests/contact-db.sql')])
 await run('psql',[...args,'-f',join(root,'tests/admin-mail-removal-db.sql')])
 await run('psql',[...args,'-f',join(root,'tests/maintenance-db.sql')])
 const catalogueTest=await run('psql',[...args,'-f',join(root,'tests/catalogue-pagination-db.sql')])
 console.log(catalogueTest.stdout)
 const notificationActor='e1111111-1111-4111-8111-111111111111',notificationUpload='e2222222-2222-4222-8222-222222222222',notificationId='e3333333-3333-4333-8333-333333333333'
 await query(`insert into auth.users(id,email) values('${notificationActor}','concurrency@example.test');
 insert into public.developer_contacts(user_id,first_name,last_name,contact_email,public_name) values('${notificationActor}','Test','Maintenance','contact@example.test','Studio');
 insert into public.game_build_uploads(id,game_id,created_by,request_id,version,status,expected_size,policy,expires_at)
 values('${notificationUpload}',public.distribution_register_game('${notificationActor}',gen_random_uuid(),'Test notification'),'${notificationActor}',gen_random_uuid(),'1.0.0','queued',100,'{"revision":"1","maxAttempts":3}',now()+interval '1 day');
 insert into public.game_submissions(id,name_or_studio,email,game_title,demo_url,game_type,description,build_upload_id)
 values('${notificationId}','Studio','contact@example.test','Jeu','https://example.test','web','Description','${notificationUpload}')`)
 const notifications=await Promise.all([1,2].map(()=>query(`select coalesce(public.distribution_claim_submission_email('${notificationId}'),'null'::jsonb)`)))
 const notificationClaims=notifications.map(result=>JSON.parse(result.stdout.trim())).filter(Boolean)
 assert.equal(notificationClaims.length,1,'Deux workers ne réservent pas la même notification')
 await query(`update public.game_submission_notifications set lease_until=now()-interval '1 second' where submission_id='${notificationId}'`)
 const replacement=JSON.parse((await query(`select public.distribution_claim_submission_email('${notificationId}')`)).stdout.trim())
 assert.notEqual(replacement.lease,notificationClaims[0].lease)
 await assert.rejects(query(`select public.distribution_finish_submission_email('${notificationId}','${notificationClaims[0].lease}',true)`),error=>/lease_lost/.test(error.stderr))
 await query(`select public.distribution_finish_submission_email('${notificationId}','${replacement.lease}',true)`)
 const reserves=await Promise.all([0,1].map(()=>query("select public.contact_reserve('aaaaaaaa-cccc-4aaa-8aaa-aaaaaaaaaaaa',repeat('a',64),repeat('b',64),repeat('c',64))")))
 assert.deepEqual(reserves.map(result=>JSON.parse(result.stdout.trim()).state).sort(),['send','waiting'])
 await query('delete from public.contact_dispatches')
 const {accountDeletionConcurrency}=await import('./account-deletion-concurrency.mjs')
 await accountDeletionConcurrency(async sql=>(await query(sql)).stdout.trim())
 // Holding the same advisory lock in another connection must make duplicate maintenance a no-op.
 const holding=query('begin;select pg_advisory_xact_lock(1667721069,1936028515);select pg_sleep(2);commit;')
 await new Promise(resolve=>setTimeout(resolve,300))
 assert.equal((await query('set role service_role;select public.distribution_cleanup_sessions()')).stdout.trim(),'f')
 await holding
 assert.equal((await query('set role service_role;select public.distribution_cleanup_sessions();select public.distribution_cleanup_sessions()')).stdout.trim().replaceAll('\r\n','\n'),'t\nt')
 await assert.rejects(query('set role anon;select public.distribution_cleanup_sessions()'))
 const {socialInterfaceIntegration}=await import('./social-interface-db.mjs')
 await socialInterfaceIntegration(async sql=>(await query(sql)).stdout.trim())
 const {socialNotificationsIntegration}=await import('./social-notifications-db.mjs')
 await socialNotificationsIntegration(async sql=>(await query(sql)).stdout.trim())
 const {moderationIntegration}=await import('./moderation-db.mjs')
 await moderationIntegration(async sql=>(await query(sql)).stdout.trim())
 }
 const {googleProfileIntegration}=await import('./google-profile-db.mjs')
 await googleProfileIntegration(async sql=>(await query(sql)).stdout.trim())
 const {gameCompatibilityIntegration}=await import('./game-compatibility-db.mjs')
 await gameCompatibilityIntegration(async sql=>(await query(sql)).stdout.trim())
 const {moderationMeasuresIntegration}=await import('./moderation-measures-db.mjs')
 await moderationMeasuresIntegration(async sql=>(await query(sql)).stdout.trim())
 const {moderationLifecycleIntegration}=await import('./moderation-lifecycle-db.mjs')
 await moderationLifecycleIntegration(async sql=>(await query(sql)).stdout.trim())
 const {moderationHistoryIntegration}=await import('./moderation-history-db.mjs')
 await moderationHistoryIntegration(async sql=>(await query(sql)).stdout.trim())
 const {moderationFactsIntegration}=await import('./moderation-facts-db.mjs')
 await moderationFactsIntegration(async sql=>(await query(sql)).stdout.trim())
 const {faqOrderingIntegration}=await import('./faq-order-db.mjs')
 await faqOrderingIntegration(async sql=>(await query(sql)).stdout.trim())
 const output=join(root,'contracts/production-schema.v1.json')
 const {buildReviewWorkflowIntegration}=await import('./build-review-workflow-db.mjs')
 await buildReviewWorkflowIntegration(async sql=>(await query(sql)).stdout.trim())
 const {buildReviewPipelineIntegration}=await import('./build-review-pipeline-db.mjs')
 await buildReviewPipelineIntegration(async sql=>(await query(sql)).stdout.trim())
 const {publicOriginsIntegration}=await import('./public-origins-db.mjs')
 await publicOriginsIntegration(async sql=>(await query(sql)).stdout.trim())
 await run('psql',[...args,'-f',join(root,'scripts/sql/public-game-origins-preflight.sql')])
 if(process.argv.includes('--write')){await mkdir(join(root,'contracts'),{recursive:true});await writeFile(output,JSON.stringify(reference)+'\n')}
 else assert.deepEqual(JSON.parse(await readFile(output,'utf8')),reference,'Regenerate the reviewed schema reference after a migration change')
 console.log('Schema drift PASS: every migration prefix, RLS/grants/function access/columns/triggers, cleanup fencing/idempotence and browser denial, disposable PostgreSQL only.')
 }
} finally {if(started)await run('pg_ctl',['-D',data,'-m','fast','-w','stop'])}
