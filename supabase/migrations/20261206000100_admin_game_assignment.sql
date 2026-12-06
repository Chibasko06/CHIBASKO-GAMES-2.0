begin;
set local lock_timeout='5s';

create function public.admin_game_owners(p_actor uuid,p_games uuid[])
returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
 perform public.account_assert_allowed(p_actor);
 if not exists(select 1 from public.admin_users where user_id=p_actor) then raise exception 'admin_required' using errcode='42501';end if;
 if coalesce(cardinality(p_games),0)>50 then raise exception 'invalid_games' using errcode='22023';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('gameId',m.game_id,'id',m.user_id,'username',p.username,'name',c.public_name) order by m.game_id,m.user_id)
  from public.game_developer_members m left join public.profiles p on p.id=m.user_id left join public.developer_contacts c on c.user_id=m.user_id
  where m.game_id=any(p_games) and m.role='owner'),'[]'::jsonb);
end $$;

create function public.admin_developer_accounts(p_actor uuid,p_search text default '')
returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
 perform public.account_assert_allowed(p_actor);
 if not exists(select 1 from public.admin_users where user_id=p_actor) then raise exception 'admin_required' using errcode='42501';end if;
 if p_search is null or length(p_search)>80 then raise exception 'invalid_search' using errcode='22023';end if;
 return coalesce((select jsonb_agg(to_jsonb(x) order by x.username,x.id) from (
  select p.id,p.username,coalesce(c.public_name,p.display_name) as name from public.profiles p left join public.developer_contacts c on c.user_id=p.id
  where strpos(lower(coalesce(p.username,'')),lower(btrim(p_search)))>0 or strpos(lower(coalesce(c.public_name,'')),lower(btrim(p_search)))>0
   or strpos(lower(coalesce(p.display_name,'')),lower(btrim(p_search)))>0
  order by p.username,p.id limit 20
 ) x),'[]'::jsonb);
end $$;

create function public.admin_save_game_assignment(p_actor uuid,p_game jsonb,p_categories uuid[],p_id uuid default null,p_expected_thumbnail text default null,p_assign boolean default false,p_owner uuid default null,p_expected_owners uuid[] default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare previous public.games; owners uuid[]; expected uuid[]; input jsonb:=p_game; result jsonb; game uuid; date_text text;
begin
 perform public.account_assert_allowed(p_actor);
 perform user_id from public.admin_users where user_id=p_actor for key share;
 if not found then raise exception 'admin_required' using errcode='42501';end if;
 if p_id is not null then
  select * into previous from public.games where id=p_id for update;
  if not found then raise exception 'game_not_found' using errcode='P0002';end if;
  if previous.active_version_id is not null or previous.external_revision_id is not null then
   if input->>'game_url' is distinct from previous.game_url or input->>'game_type' is distinct from previous.game_type
    or input->>'multiplayer_game_id' is distinct from previous.multiplayer_game_id then raise exception 'validated_source_locked' using errcode='22023';end if;
  end if;
  -- Les anciennes métadonnées retirées du formulaire ne sont pas effacées.
  input:=jsonb_build_object('provider_name',previous.provider_name,'source_page_url',previous.source_page_url)||input;
 end if;
 if p_assign then
  if p_expected_owners is null or array_position(p_expected_owners,null) is not null then raise exception 'expected_owners_required' using errcode='22023';end if;
  perform user_id from public.game_developer_members where game_id=p_id and role='owner' order by user_id for update;
  select coalesce(array_agg(user_id order by user_id),'{}'::uuid[]) into owners from public.game_developer_members where game_id=p_id and role='owner';
  select coalesce(array_agg(distinct id order by id),'{}'::uuid[]) into expected from unnest(p_expected_owners) id;
  if owners is distinct from expected then raise exception 'owner_changed' using errcode='40001';end if;
  if p_owner is not null then
   perform id from public.profiles where id=p_owner for key share;
   if not found then raise exception 'developer_account_not_found' using errcode='22023';end if;
  end if;
 end if;
 date_text:=nullif(input->>'release_date_text','');
 if date_text is not null and (p_id is null or date_text is distinct from previous.release_date_text) then
  if date_text !~ '^\d{4}-\d{2}-\d{2}$' or left(date_text,4)='0000' then raise exception 'invalid_release_date' using errcode='22023';end if;
  begin
   if to_char(date_text::date,'YYYY-MM-DD')<>date_text then raise exception 'invalid_release_date' using errcode='22023';end if;
  exception when datetime_field_overflow or invalid_datetime_format then raise exception 'invalid_release_date' using errcode='22023';end;
 end if;
 result:=public.admin_save_game(p_actor,input,p_categories,p_id,p_expected_thumbnail);
 game:=(result->'game'->>'id')::uuid;
 if p_assign then
  delete from public.game_developer_members where game_id=game and role='owner' and (p_owner is null or user_id<>p_owner);
  if p_owner is not null then insert into public.game_developer_members(game_id,user_id,role) values(game,p_owner,'owner')
   on conflict(game_id,user_id) do update set role='owner';end if;
 end if;
 return result;
end $$;

revoke all on function public.admin_game_owners(uuid,uuid[]),public.admin_developer_accounts(uuid,text),public.admin_save_game_assignment(uuid,jsonb,uuid[],uuid,text,boolean,uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.admin_game_owners(uuid,uuid[]),public.admin_developer_accounts(uuid,text),public.admin_save_game_assignment(uuid,jsonb,uuid[],uuid,text,boolean,uuid,uuid[]) to service_role;
commit;
