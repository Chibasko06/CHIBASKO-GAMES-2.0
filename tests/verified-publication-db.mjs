import assert from 'node:assert/strict'
import {deliverSubmissionNotifications} from '../lib/game-distribution/submission-notifications.ts'

export async function verifiedPublicationIntegration(query){
 const admin='ad110000-0000-4000-8000-000000000001',verified='ad110000-0000-4000-8000-000000000002',unverified='ad110000-0000-4000-8000-000000000003',noProfile='ad110000-0000-4000-8000-000000000004'
 await query(`insert into auth.users(id,email) values('${admin}','fixture-admin@example.test'),('${verified}','fixture-account@example.test'),('${unverified}','unconfirmed@example.test'),('${noProfile}','no-profile@example.test');
 insert into public.admin_users(user_id) values('${admin}');
 insert into public.developer_contacts(user_id,first_name,last_name,contact_email,public_name) values('${verified}','Verified','Fixture','professional@example.test','Verified studio'),('${unverified}','Unverified','Fixture','unverified-pro@example.test','Unverified studio');
 update public.developer_contacts set email_verified_at=clock_timestamp() where user_id='${verified}';
 update public.game_submission_notifications set next_attempt_at=clock_timestamp()+interval '1 day';`)
 const json=value=>Array.from(JSON.stringify(value),c=>c.charCodeAt(0)>126?String.fromCharCode(92)+'u'+c.charCodeAt(0).toString(16).padStart(4,'0'):c).join('').replaceAll("'","''")
 const input={title:'Manual fixture',slug:'verified-manual-fixture',game_type:'classic',game_url:'https://example.com/game',is_published:false}
 const save=(value,id=null,owner=undefined,expected=[])=>`set role service_role;select public.admin_save_game_assignment('${admin}','${json(value)}','{}',${id?`'${id}'`:'null'},null,${owner!==undefined},${owner?`'${owner}'`:'null'},array[${expected.map(x=>`'${x}'::uuid`).join(',')}]::uuid[])`
 const fail=async(sql,pattern)=>assert.rejects(query(sql),error=>pattern.test(error.stderr))
 const list=JSON.parse(await query(`set role service_role;select public.admin_developer_accounts('${admin}','')`))
 assert.ok(list.some(x=>x.id===verified));assert.ok(!list.some(x=>x.id===unverified||x.id===noProfile))
 for(const owner of [unverified,noProfile]){
  assert.equal(await query(`set role service_role;select public.admin_developer_account_eligible('${admin}','${owner}')`),'f')
  await fail(save(input,null,owner),/developer_account_unverified/)
 }
 await fail(`set role service_role;select public.admin_developer_account_eligible('${verified}','${verified}')`,/admin_required/)
 for(const role of ['anon','authenticated'])await fail(`set role ${role};select public.admin_developer_account_eligible('${admin}','${verified}')`,/permission denied/)
 const id=JSON.parse(await query(save(input,null,verified))).game.id
 const count=async(game=id)=>Number(await query(`select count(*) from public.game_submission_notifications where game_id='${game}'`))
 assert.equal(await count(),0,'Un rattachement ou brouillon ne déclenche aucun mail')
 const published={...input,is_published:true}
 const race=await Promise.all([query(save(published,id)),query(save(published,id))])
 assert.equal(race.length,2);assert.equal(await count(),1,'Une seule publication enregistrée malgré les requêtes simultanées')
 await query(save({...published,title:'Edited title'},id));assert.equal(await count(),1)
 await query(save(input,id));await query(save(published,id));assert.equal(await count(),1,'Une remise en ligne ne renvoie pas le message')
 assert.equal(await query(`select submission_id is null and verification_id is null and developer_user_id='${verified}' from public.game_submission_notifications where game_id='${id}'`),'t')
 assert.equal(await query('set role service_role;select public.distribution_claim_submission_email_events() is null'),'t','Un ancien Worker ne réserve pas les nouvelles publications manuelles')
 const bareInput={...published,slug:'manual-without-owner'}
 const bare=JSON.parse(await query(save(bareInput))).game.id
 assert.equal(await count(bare),0)
 await query(save(bareInput,bare,verified,[]));assert.equal(await count(bare),0,'Un rattachement après publication ne notifie pas rétroactivement')
 // Les anciennes attributions restent éditables même si leur adresse perd sa vérification.
 await query(`update public.developer_contacts set email_verified_at=null where user_id='${verified}'`)
 await query(save(published,id))
 assert.equal(await query(`select count(*) from public.game_developer_members where game_id='${id}' and user_id='${verified}'`),'1')
 await fail(save({...input,slug:'no-new-unverified'},null,verified),/developer_account_unverified/)
 assert.equal(await query(`set role service_role;select public.distribution_claim_submission_email_events(null,true) is null`),'t','Aucun envoi vers une adresse devenue non vérifiée')
 await query(`update public.developer_contacts set email_verified_at=clock_timestamp() where user_id='${verified}'`)
 let requests=0,accepted=null
 const attempts=[]
 const db={call:async(name,args)=>{
  const allowed={distribution_claim_submission_email_events:()=>`select public.distribution_claim_submission_email_events(null,true)`,distribution_claim_submission_email:()=>`select public.distribution_claim_submission_email()`,
   distribution_prepare_submission_email:()=>`select public.distribution_prepare_submission_email('${args.p_id}','${args.p_lease}','${json(args.p_message)}')`,
   distribution_finish_submission_email:()=>`select public.distribution_finish_submission_email('${args.p_id}','${args.p_lease}',${args.p_success})`}
  assert.ok(allowed[name],name)
  const value=await query('set role service_role;'+allowed[name]())
  return value?JSON.parse(value):null
 }}
 const env={GAME_SUBMISSION_NOTIFICATIONS_ENABLED:'1',GAME_DEVELOPER_NOTIFICATIONS_ENABLED:'1',RESEND_API_KEY:'fixture-only',RESEND_FROM_EMAIL:'noreply@chibaskogames.fr',GAME_SUBMISSION_NOTIFY_EMAIL:'developers@chibaskogames.fr'}
 const options={limit:1,log(){},fetcher:async(url,init)=>{
  assert.equal(url,'https://api.resend.com/emails');requests++;accepted=JSON.parse(init.body)
  attempts.push({key:init.headers['Idempotency-Key'],body:init.body})
  assert.match(init.headers['Idempotency-Key'],/^submission-review\//)
  if(requests===1)return Response.json({message:'Temporary fixture failure'},{status:503})
  return Response.json({id:'simulated-only'})
 }}
 assert.equal(await deliverSubmissionNotifications(db,{...env,GAME_DEVELOPER_NOTIFICATIONS_ENABLED:'0'},options),0)
 assert.equal(requests,0)
 assert.equal(await deliverSubmissionNotifications(db,env,options),0)
 assert.equal(await query(`select sent_at is null and attempts=1 and last_error='delivery_failed' from public.game_submission_notifications where game_id='${id}'`),'t')
 await query(`update public.game_submission_notifications set next_attempt_at=clock_timestamp() where game_id='${id}'`)
 assert.equal(await deliverSubmissionNotifications(db,env,options),1)
 assert.deepEqual(accepted.to,['professional@example.test']);assert.match(accepted.text,/Manual fixture/)
 assert.match(accepted.text,/https:\/\/chibaskogames.fr\/games\/verified-manual-fixture/)
 assert.match(accepted.html,/Voir le jeu/);assert.doesNotMatch(accepted.text,/Version : null/)
 assert.equal(await deliverSubmissionNotifications(db,env,options),0);assert.equal(requests,2)
 assert.deepEqual(attempts[0],attempts[1],'La reprise utilise le même contenu figé et la même clé Resend')
 assert.equal(await query(`select sent_at is not null from public.game_submission_notifications where game_id='${id}'`),'t')
 // Un rollback ne rend aucune notification visible au consommateur.
 await query(`begin;${save({...published,slug:'manual-rollback'},null,verified)};rollback;`)
 assert.equal(await query("select count(*) from public.games where slug='manual-rollback'"),'0')
 assert.equal(await query("select count(*) from public.game_submission_notifications where notification->>'publicSlug'='manual-rollback'"),'0')
}
