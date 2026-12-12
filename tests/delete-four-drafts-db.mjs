import assert from 'node:assert/strict'

export async function setupFourDraftsFixture(query){
 const ids=['d417db7c-3cd8-44cf-ae9d-4c967f0d8984','2b5e1afd-4c54-4cdb-a873-793ea502c49f','d8c85dc2-9bd6-4d8f-b3d0-2c685a9ebe60','274263f3-f339-4ad6-a4be-55feeef43ee2']
 const titles=['STAR AGAINST THE DARK','SCARECROW SMASHER','BRIDGE STRESS TEST','WARSHIP WORKSHOP']
 const actor='dc120000-0000-4000-8000-000000000001'
 // Les associations titre/UUID ci-dessous sont des fixtures, jamais une lecture de production.
 await query(`insert into auth.users(id,email) values('${actor}','draft-cleanup-fixture@example.test');
 insert into public.developer_contacts(user_id,first_name,last_name,contact_email,public_name) values('${actor}','Cleanup','Fixture','cleanup-professional@example.test','Cleanup fixture');
 update public.developer_contacts set email_verified_at=now() where user_id='${actor}'`)
 for(let i=0;i<ids.length;i++)await query(`insert into public.games(id,title,slug,game_type,game_url,is_published) values('${ids[i]}','${titles[i]}','draft-cleanup-${i}','classic','https://example.com',false);
 insert into public.games(title,slug,game_type,game_url,is_published) values('${titles[i]}','published-cleanup-control-${i}','classic','https://example.com',true);
 insert into public.game_developer_registrations(actor,request_id,game_id) values('${actor}',gen_random_uuid(),'${ids[i]}');
 insert into public.game_developer_members(game_id,user_id,role) values('${ids[i]}','${actor}','owner');
 insert into public.game_submissions(id,name_or_studio,email,game_title,demo_url,game_type,description)
 values('dc120000-0000-4000-8000-00000000001${i}','Cleanup fixture','cleanup-professional@example.test','${titles[i]}','https://example.com/game','classic','Fixture');
 insert into public.game_external_revisions(id,submission_id,game_id,developer_id,submitted_url,submitted_origin)
 values('dc120000-0000-4000-8000-00000000002${i}','dc120000-0000-4000-8000-00000000001${i}','${ids[i]}','${actor}','https://example.com/game','https://example.com');
 insert into public.game_external_review_events(revision_id,actor_id,action,reason)
 values('dc120000-0000-4000-8000-00000000002${i}','${actor}','correction','Fixture correction')`)
}

export async function deleteFourDraftsIntegration(query,runFile){
 const ids=['d417db7c-3cd8-44cf-ae9d-4c967f0d8984','2b5e1afd-4c54-4cdb-a873-793ea502c49f','d8c85dc2-9bd6-4d8f-b3d0-2c685a9ebe60','274263f3-f339-4ad6-a4be-55feeef43ee2']
 const titles=['STAR AGAINST THE DARK','SCARECROW SMASHER','BRIDGE STRESS TEST','WARSHIP WORKSHOP']
 const targets=ids.map(id=>`'${id}'::uuid`).join(',')
 const script='scripts/sql/archive/delete-four-ant-games-drafts.sql'
 const untouched=async()=>query(`select md5(coalesce(jsonb_agg(to_jsonb(g) order by g.id)::text,'')) from public.games g where id not in(${targets})`)
 const others=await untouched()
 const accounts=await query('select md5(jsonb_agg(to_jsonb(a) order by id)::text) from auth.users a')
 const profiles=await query('select md5(jsonb_agg(to_jsonb(p) order by id)::text) from public.profiles p')
 await runFile('scripts/sql/archive/inspect-four-ant-games-drafts.sql')
 const fails=async()=>{
  await assert.rejects(runFile(script))
  assert.equal(await query(`select count(*) from public.games where id in(${targets})`),'4')
  assert.equal(await untouched(),others)
 }
 await query(`update public.games set is_published=true where id='${ids[0]}'`)
 await fails()
 await query(`update public.games set is_published=false where id='${ids[0]}';update public.games set title='Wrong fixture title' where id='${ids[1]}'`)
 await fails()
 await query(`update public.games set title='${titles[1]}' where id='${ids[1]}';create table public.draft_cleanup_probe(game_id uuid references public.games(id) on delete cascade);insert into public.draft_cleanup_probe values('${ids[0]}')`)
 await fails()
 await query(`drop table public.draft_cleanup_probe;create table public.draft_cleanup_probe(game_id uuid references public.game_submission_drafts(game_id) on delete cascade);insert into public.draft_cleanup_probe values('${ids[0]}')`)
 await fails()
 await query('drop table public.draft_cleanup_probe')
 await query("update public.game_submission_notifications set lease_token=gen_random_uuid(),lease_until=now()+interval '2 minutes' where submission_id='dc120000-0000-4000-8000-000000000010'")
 await fails()
 await query("update public.game_submission_notifications set lease_token=null,lease_until=null where submission_id='dc120000-0000-4000-8000-000000000010';insert into public.game_external_review_events(revision_id,action) values('dc120000-0000-4000-8000-000000000020','publish')")
 await fails()
 await query("delete from public.game_external_review_events where revision_id='dc120000-0000-4000-8000-000000000020' and action='publish'")
 const result=await runFile(script)
 assert.match(result.stdout,/quatre_jeux_supprimes/)
 assert.equal(await query(`select count(*) from public.games where id in(${targets})`),'0')
 for(const table of ['game_developer_registrations','game_developer_members','game_submission_drafts'])assert.equal(await query(`select count(*) from public.${table} where game_id in(${targets})`),'0')
 assert.equal(await query("select count(*) from public.game_submissions where id::text like 'dc120000-0000-4000-8000-00000000001%'"),'0')
 assert.equal(await query("select count(*) from public.game_external_revisions where id::text like 'dc120000-0000-4000-8000-00000000002%'"),'0')
 assert.equal(await query("select count(*) from public.game_submission_notifications where submission_id::text like 'dc120000-0000-4000-8000-00000000001%'"),'0')
 assert.equal(await untouched(),others,'Les autres jeux, y compris les quatre homonymes publiés, restent identiques')
 assert.equal(await query('select md5(jsonb_agg(to_jsonb(a) order by id)::text) from auth.users a'),accounts)
 assert.equal(await query('select md5(jsonb_agg(to_jsonb(p) order by id)::text) from public.profiles p'),profiles)
 await assert.rejects(runFile(script),'Une seconde exécution ne supprime aucun autre jeu')
 assert.equal(await untouched(),others)
 console.log('Draft cleanup SQL PASS: URL revisions, submissions, decisions, notifications, active leases, published history, unknown FK and retained public games/accounts. Disposable database only.')
}
