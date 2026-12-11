import assert from 'node:assert/strict'

// Les comptes et jeux de cette fixture sont créés uniquement dans PostgreSQL jetable.
export async function adminGameAssignmentIntegration(query) {
 const admin='ad060000-0000-4000-8000-000000000001',first='ad060000-0000-4000-8000-000000000002',second='ad060000-0000-4000-8000-000000000003',editor='ad060000-0000-4000-8000-000000000004'
 await query(`insert into auth.users(id,email) values('${admin}','admin-fixture@example.test'),('${first}','first-fixture@example.test'),('${second}','second-fixture@example.test'),('${editor}','editor-fixture@example.test');
 insert into public.admin_users(user_id) values('${admin}');
 update public.profiles set display_name='Studio existant de recette' where id='${second}';
 insert into public.developer_contacts(user_id,first_name,last_name,contact_email,public_name) values
 ('${first}','First','Fixture','first-pro@example.test','First fixture'),('${second}','Second','Fixture','second-pro@example.test','Second fixture');
 update public.developer_contacts set email_verified_at=clock_timestamp() where user_id in ('${first}','${second}');`)
 const input={title:'Attribution jetable',slug:'admin-assignment-fixture',game_type:'classic',game_url:'https://example.com/game',developer_name:'Independent credit',provider_name:'Historical provider',source_page_url:'https://example.com/source',is_published:false,release_date_text:'2026-12-06'}
 const save=(game,id=null,owner=undefined,expected=[])=>`set role service_role;select public.admin_save_game_assignment('${admin}','${JSON.stringify(game)}'::jsonb,'{}',${id?`'${id}'`:'null'},null,${owner!==undefined},${owner?`'${owner}'`:'null'},array[${expected.map(x=>`'${x}'::uuid`).join(',')}]::uuid[])`
 const result=JSON.parse(await query(save(input,null,first)))
 const id=result.game.id
 const fail=async(sql,pattern)=>assert.rejects(query(sql),error=>pattern.test(error.stderr))
 const ownerIds=async()=>JSON.parse(await query(`select coalesce(json_agg(user_id order by user_id),'[]') from public.game_developer_members where game_id='${id}' and role='owner'`))
 assert.deepEqual(await ownerIds(),[first])
 const found=JSON.parse(await query(`set role service_role;select public.admin_developer_accounts('${admin}','Studio existant')`))
 assert.ok(found.some(x=>x.id===second),'Recherche parmi les fiches professionnelles vérifiées')
 assert.ok(found.every(x=>!Object.hasOwn(x,'email')))
 for(const signature of ['admin_developer_accounts(uuid,text)','admin_game_owners(uuid,uuid[])','admin_save_game_assignment(uuid,jsonb,uuid[],uuid,text,boolean,uuid,uuid[])']) {
  assert.equal(await query(`select has_function_privilege('authenticated','public.${signature}','execute') or has_function_privilege('anon','public.${signature}','execute')`),'f')
 }
 await fail(`set role service_role;select public.admin_developer_accounts('${first}')`,/admin_required/)
 await fail(save(input,id,second,[first]).replace(`'${admin}'`,`'${first}'`),/admin_required/)
 await query(`insert into public.game_developer_members(game_id,user_id,role) values('${id}','${editor}','editor')`)
 const {provider_name,source_page_url,...editable}=input
 await query(save({...editable,title:'Modified title'},id))
 assert.deepEqual(await ownerIds(),[first],'Une sauvegarde sans changement explicite préserve le propriétaire')
 assert.equal(await query(`select provider_name||'|'||source_page_url from public.games where id='${id}'`),provider_name+'|'+source_page_url)
 await fail(save({...editable,title:'Must not be saved'},id,'ad060000-0000-4000-8000-000000000099',[first]),/developer_account_not_found/)
 assert.equal(await query(`select title from public.games where id='${id}'`),'Modified title')
 await query(save(editable,id,second,[first]))
 assert.deepEqual(await ownerIds(),[second])
 assert.equal(await query(`select public.distribution_can_upload('${first}','${id}')`),'f')
 assert.equal(await query(`select public.distribution_can_upload('${second}','${id}')`),'t')
 assert.equal(await query(`select public.distribution_can_upload('${editor}','${id}')`),'t')
 assert.ok(JSON.parse(await query(`set role service_role;select public.distribution_developer_workspace('${second}','${id}')`)).games.some(game=>game.id===id))
 await fail(`set role service_role;select public.distribution_developer_workspace('${first}','${id}')`,/forbidden/)
 assert.equal(await query(`select developer_name from public.games where id='${id}'`),'Independent credit')
 await fail(save(editable,id,first,[first]),/owner_changed/)
 // Les deux transactions partent du même état. Une seule peut changer le propriétaire.
 const raced=await Promise.allSettled([query(save(editable,id,first,[second])),query(save(editable,id,null,[second]))])
 assert.equal(raced.filter(x=>x.status==='fulfilled').length,1)
 assert.match(raced.find(x=>x.status==='rejected').reason.stderr,/owner_changed/)
 await query(save(editable,id,null,await ownerIds()))
 assert.deepEqual(await ownerIds(),[])
 assert.equal(await query(`select count(*) from public.game_developer_members where game_id='${id}' and user_id='${editor}' and role='editor'`),'1')
 await fail(save({...editable,release_date_text:'2026-02-30'},id),/invalid_release_date/)
 await query(`update public.games set release_date_text='Summer 2020' where id='${id}'`)
 await query(save({...editable,release_date_text:'Summer 2020'},id))
 assert.equal(await query(`select release_date_text from public.games where id='${id}'`),'Summer 2020')
 await query(save(editable,id))
 assert.equal(await query(`select release_date_text from public.games where id='${id}'`),'2026-12-06')
 const historical='ef403000-0000-4000-8000-000000000003'
 const old=JSON.parse(await query(`select row_to_json(g) from public.games g where id='${historical}'`))
 // Cette révision historique provient de la fixture précédant la fermeture des dépôts URL.
 await query(`set role service_role;select public.distribution_external_review('ef403000-0000-4000-8000-000000000001','ef403000-0000-4000-8000-000000000005','approve',null,'https://play.example.com',true);select public.distribution_external_review('ef403000-0000-4000-8000-000000000001','ef403000-0000-4000-8000-000000000005','publish')`)
 const published=JSON.parse(await query(`select row_to_json(g) from public.games g where id='${historical}'`))
 const source={...editable,slug:old.slug,game_type:published.game_type,game_url:published.game_url,multiplayer_game_id:published.multiplayer_game_id,is_published:published.is_published}
 await fail(save({...source,game_url:'https://example.com/replacement'},historical),/validated_source_locked/)
 assert.equal(await query(`select game_url from public.games where id='${historical}'`),published.game_url)
}
