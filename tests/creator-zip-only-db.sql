begin;
set local role service_role;
do $$
declare admin_id uuid:='ef403000-0000-4000-8000-000000000001';
 owner_id uuid:='ef403000-0000-4000-8000-000000000002';
 game uuid:='ef403000-0000-4000-8000-000000000003';
 revision uuid:='ef403000-0000-4000-8000-000000000005'; result jsonb; manual uuid;
begin
 if not exists(select 1 from public.game_external_revisions where id=revision and submitted_url='https://play.example.com/new') then raise exception 'history lost';end if;
 begin
  perform public.distribution_submit_external(owner_id,game,gen_random_uuid(),'https://play.example.com/new','https://play.example.com');
  raise exception 'URL accepted';
 exception when raise_exception then if sqlerrm<>'zip_required' then raise;end if;end;
 begin
  insert into public.game_external_revisions(id,submission_id,game_id,developer_id,submitted_url,submitted_origin)
  values(gen_random_uuid(),'ef403000-0000-4000-8000-000000000004',game,owner_id,'https://play.example.com/new','https://play.example.com');
  raise exception 'direct URL insert accepted';
 exception when raise_exception then if sqlerrm<>'zip_required' then raise;end if;end;
 if public.distribution_external_preview(owner_id,revision)->>'url'<>'https://play.example.com/new' then raise exception 'preview lost';end if;
 perform public.distribution_external_review(admin_id,revision,'approve',null,'https://play.example.com',true);
 perform public.distribution_external_review(admin_id,revision,'publish');
 if public.distribution_external_public_launch(game)->>'url'<>'https://play.example.com/new' then raise exception 'launch lost';end if;
 result:=public.admin_save_game(admin_id,jsonb_build_object('title','Manual external','slug','manual-external-closed-fixture','game_type','classic','game_url','https://play.example.com/manual','is_beta',false,'is_published',true),array[]::uuid[]);
 manual:=(result->'game'->>'id')::uuid;
 if public.distribution_external_public_launch(manual)->>'kind'<>'legacy' then raise exception 'manual catalogue lost';end if;
 perform public.admin_save_game(admin_id,jsonb_build_object('title','Manual external','slug','manual-external-closed-fixture','game_type','classic','game_url','https://play.example.com/manual-updated','is_beta',false,'is_published',true),array[]::uuid[],manual);
 if (select game_url from public.games where id=manual)<>'https://play.example.com/manual-updated' then raise exception 'manual editing lost';end if;
 if has_table_privilege('authenticated','public.game_external_revisions','INSERT') or has_table_privilege('authenticated','public.game_submissions','INSERT') or has_function_privilege('authenticated','public.distribution_submit_external(uuid,uuid,uuid,text,text,text)','EXECUTE') then raise exception 'creator direct access';end if;
end $$;
rollback;
