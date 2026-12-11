import assert from 'node:assert/strict'

export async function adminGameDeletionIntegration(query){
 const ids=['d417db7c-3cd8-44cf-ae9d-4c967f0d8984','2b5e1afd-4c54-4cdb-a873-793ea502c49f','d8c85dc2-9bd6-4d8f-b3d0-2c685a9ebe60','274263f3-f339-4ad6-a4be-55feeef43ee2']
 const admin='dc120000-0000-4000-8000-000000000099',owner='dc120000-0000-4000-8000-000000000001'
 await query(`insert into auth.users(id) values('${admin}');insert into public.admin_users(user_id) values('${admin}')`)
 const expected=id=>query(`select jsonb_build_object('title',title,'slug',slug,'isPublished',is_published,'activeVersionId',active_version_id,'externalRevisionId',external_revision_id) from public.games where id='${id}'`)
 const call=async(id,{actor=admin,confirmation='SUPPRIMER',snapshot}={})=>{
  const actual=snapshot??await expected(id)
  return query(`set role service_role;select public.admin_delete_game('${actor}','${id}','${actual}','${confirmation}')`)
 }
 const fail=async(request,pattern)=>assert.rejects(request,error=>pattern.test(error.stderr))
 const hash=table=>query(`select md5(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text)::text,'')) from ${table} r`)
 const accounts=await hash('auth.users'),profiles=await hash('public.profiles'),contacts=await hash('public.developer_contacts')
 const others=await query(`select md5(jsonb_agg(to_jsonb(g) order by id)::text) from public.games g where id not in(${ids.map(id=>`'${id}'`).join(',')})`)
 assert.equal(await query("select has_function_privilege('anon','public.admin_delete_game(uuid,uuid,jsonb,text)','execute') or has_function_privilege('authenticated','public.admin_delete_game(uuid,uuid,jsonb,text)','execute')"),'f')
 assert.equal(await query("select has_table_privilege('service_role','public.game_external_revisions','delete')"),'f','Aucun droit global DELETE ajouté')
 await fail(call(ids[0],{actor:owner}),/admin_required/)
 await fail(call(ids[0],{confirmation:'NON'}),/invalid_confirmation/)
 await fail(call(ids[0],{snapshot:'{}'}),/game_changed/)
 await query(`update public.games set is_published=true where id='${ids[0]}'`)
 await fail(call(ids[0]),/game_delete_protected/)
 await query(`update public.games set is_published=false where id='${ids[0]}';update public.game_submission_notifications set lease_token=gen_random_uuid(),lease_until=now()+interval '2 minutes' where submission_id='dc120000-0000-4000-8000-000000000010'`)
 await fail(call(ids[0]),/game_delete_busy/)
 await query("update public.game_submission_notifications set lease_token=null,lease_until=null where submission_id='dc120000-0000-4000-8000-000000000010';insert into public.game_external_review_events(revision_id,action) values('dc120000-0000-4000-8000-000000000020','publish')")
 await fail(call(ids[0]),/game_delete_protected/)
 await query(`delete from public.game_external_review_events where revision_id='dc120000-0000-4000-8000-000000000020' and action='publish';create table public.admin_delete_probe(game_id uuid references public.games(id) on delete cascade);insert into public.admin_delete_probe values('${ids[0]}')`)
 await fail(call(ids[0]),/game_delete_dependencies/)
 await query('drop table public.admin_delete_probe')
 await query(`begin;
 insert into public.game_build_uploads(id,game_id,created_by,request_id,version,status,expected_size,policy,expires_at)
 values('dc120000-0000-4000-8000-000000000088','${ids[1]}','${owner}',gen_random_uuid(),'1.0.0','created',1,'{"revision":"1"}',now()+interval '1 day');
 do $$ begin
  begin
   perform public.admin_delete_game('${admin}','${ids[1]}','${await expected(ids[1])}','SUPPRIMER');
   raise exception 'build_accepted';
  exception when raise_exception then if sqlerrm<>'game_delete_builds' then raise;end if;end;
 end $$;
 rollback;`)
 assert.equal(await query(`select count(*) from public.games where id in(${ids.map(id=>`'${id}'`).join(',')})`),'4','Les refus sont atomiques')
 const snapshot=await expected(ids[0])
 const race=await Promise.allSettled([call(ids[0],{snapshot}),call(ids[0],{snapshot})])
 assert.equal(race.filter(x=>x.status==='fulfilled').length,1)
 assert.match(race.find(x=>x.status==='rejected').reason.stderr,/game_not_found/)
 const removed=JSON.parse(race.find(x=>x.status==='fulfilled').value)
 assert.equal(removed.id,ids[0]);assert.equal(removed.deleted.games,1);assert.equal(removed.deleted.game_external_revisions,1)
 assert.ok(removed.deleted.game_submission_notifications>0)
 for(const id of ids.slice(1))assert.equal(JSON.parse(await call(id)).deleted.games,1)
 assert.equal(await query("select count(*) from public.game_submissions where id::text like 'dc120000-0000-4000-8000-00000000001%'"),'0')
 assert.equal(await query(`select md5(jsonb_agg(to_jsonb(g) order by id)::text) from public.games g where id not in(${ids.map(id=>`'${id}'`).join(',')})`),others)
 assert.equal(await hash('auth.users'),accounts);assert.equal(await hash('public.profiles'),profiles);assert.equal(await hash('public.developer_contacts'),contacts)
}
