begin;
set local lock_timeout='5s';
create function public.admin_delete_game(p_actor uuid,p_game uuid,p_expected jsonb,p_confirmation text)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $$
declare g public.games; revisions uuid[]; submissions uuid[]; item record; edge record;
 total bigint; child_predicate text; counts jsonb:='{}'; plan jsonb:='[
 {"seq":1,"table_name":"game_submission_notifications","predicate":"(r.submission_id=any($3) or r.game_id=$1)"},
 {"seq":2,"table_name":"game_external_review_events","predicate":"r.revision_id=any($2)"},
 {"seq":3,"table_name":"game_external_revisions","predicate":"r.id=any($2)"},
 {"seq":4,"table_name":"game_submissions","predicate":"r.id=any($3)"},
 {"seq":5,"table_name":"game_submission_drafts","predicate":"r.game_id=$1"},
 {"seq":6,"table_name":"game_categories","predicate":"r.game_id=$1"},
 {"seq":7,"table_name":"game_developer_members","predicate":"r.game_id=$1"},
 {"seq":8,"table_name":"game_developer_registrations","predicate":"r.game_id=$1"},
 {"seq":9,"table_name":"favorites","predicate":"r.game_id=$1"},
 {"seq":10,"table_name":"play_history","predicate":"r.game_id=$1"},
 {"seq":11,"table_name":"game_reactions","predicate":"r.game_id=$1"},
 {"seq":12,"table_name":"game_reviews","predicate":"r.game_id=$1"},
 {"seq":13,"table_name":"social_share_cooldowns","predicate":"r.game_id=$1"},
 {"seq":14,"table_name":"multiplayer_game_policies","predicate":"r.game_id=$1"},
 {"seq":15,"table_name":"games","predicate":"r.id=$1"}]';
begin
 perform public.account_assert_allowed(p_actor);
 perform user_id from public.admin_users where user_id=p_actor for key share;
 if not found then raise exception 'admin_required' using errcode='42501';end if;
 if p_game is null or p_confirmation is distinct from 'SUPPRIMER' or p_expected is null then raise exception 'invalid_confirmation' using errcode='22023';end if;
 -- Le plan est fixe, sans nom de table ou filtre fourni par l'appelant.
 -- Les verrous empêchent les changements de dépendances pendant la transaction.
 for item in select * from jsonb_to_recordset(plan) as x(seq integer,table_name text,predicate text) order by table_name loop
  execute format('lock table public.%I in share row exclusive mode',item.table_name);
 end loop;
 select * into g from public.games where id=p_game for update;
 if not found then raise exception 'game_not_found' using errcode='P0002';end if;
 if p_expected is distinct from jsonb_build_object('title',g.title,'slug',g.slug,'isPublished',g.is_published,'activeVersionId',g.active_version_id,'externalRevisionId',g.external_revision_id) then
  raise exception 'game_changed' using errcode='40001';end if;
 if g.is_published or g.active_version_id is not null or g.external_revision_id is not null or to_jsonb(g)->>'manual_publication_at' is not null then
  raise exception 'game_delete_protected';end if;
 if exists(select 1 from public.game_build_uploads where game_id=p_game) or exists(select 1 from public.game_versions where game_id=p_game)
  or exists(select 1 from public.game_submission_drafts where game_id=p_game and upload_id is not null) then raise exception 'game_delete_builds';end if;
 select coalesce(array_agg(id),'{}'::uuid[]),coalesce(array_agg(submission_id),'{}'::uuid[]) into revisions,submissions from public.game_external_revisions where game_id=p_game;
 if exists(select 1 from public.game_submissions where id=any(submissions) and build_upload_id is not null) then raise exception 'game_delete_builds';end if;
 if exists(select 1 from public.game_external_review_events where revision_id=any(revisions) and action in('publish','suspend','withdraw')) then raise exception 'game_delete_protected';end if;
 if exists(select 1 from public.game_submission_notifications where (submission_id=any(submissions) or game_id=p_game) and lease_until>clock_timestamp()) then raise exception 'game_delete_busy';end if;

 -- Refuser toute ligne référente hors du plan, y compris les CASCADE et SET NULL.
 for edge in
  select fk.oid,n.nspname,c.relname,x.predicate,x.table_name as parent_name,
   string_agg(format('child.%I=parent.%I',ca.attname,pa.attname),' and ' order by k.ord) as join_sql
  from pg_catalog.pg_constraint fk join pg_catalog.pg_class c on c.oid=fk.conrelid join pg_catalog.pg_namespace n on n.oid=c.relnamespace
  join jsonb_to_recordset(plan) as x(seq integer,table_name text,predicate text) on fk.confrelid=to_regclass('public.'||x.table_name)
  cross join lateral unnest(fk.conkey,fk.confkey) with ordinality k(child_att,parent_att,ord)
  join pg_catalog.pg_attribute ca on ca.attrelid=fk.conrelid and ca.attnum=k.child_att
  join pg_catalog.pg_attribute pa on pa.attrelid=fk.confrelid and pa.attnum=k.parent_att
  where fk.contype='f' group by fk.oid,n.nspname,c.relname,x.predicate,x.table_name
 loop
  child_predicate:=null;
  if edge.nspname='public' then select replace(x.predicate,'r.','child.') into child_predicate from jsonb_to_recordset(plan) as x(seq integer,table_name text,predicate text) where x.table_name=edge.relname;end if;
  execute format('select count(*) from %I.%I child join public.%I parent on %s where (%s) and not coalesce((%s),false)',
   edge.nspname,edge.relname,edge.parent_name,edge.join_sql,replace(edge.predicate,'r.','parent.'),coalesce(child_predicate,'false')) into total using p_game,revisions,submissions;
  if total>0 then raise exception 'game_delete_dependencies';end if;
 end loop;
 if exists(select 1 from pg_catalog.pg_trigger tr join pg_catalog.pg_class c on c.oid=tr.tgrelid join pg_catalog.pg_namespace n on n.oid=c.relnamespace
  join jsonb_to_recordset(plan) as x(seq integer,table_name text,predicate text) on x.table_name=c.relname
  where n.nspname='public' and not tr.tgisinternal and tr.tgenabled<>'D' and (tr.tgtype::integer & 8)<>0) then raise exception 'game_delete_dependencies';end if;
 for item in select * from jsonb_to_recordset(plan) as x(seq integer,table_name text,predicate text) order by seq loop
  execute format('with removed as(delete from public.%I r where %s returning 1) select count(*) from removed',item.table_name,item.predicate) into total using p_game,revisions,submissions;
  if item.table_name='games' and total<>1 then raise exception 'game_changed' using errcode='40001';end if;
  counts:=counts||jsonb_build_object(item.table_name,total);
 end loop;
 return jsonb_build_object('id',g.id,'title',g.title,'deleted',counts,'filesRetained',true);
end $$;
alter function public.admin_delete_game(uuid,uuid,jsonb,text) owner to postgres;
revoke all on function public.admin_delete_game(uuid,uuid,jsonb,text) from public,anon,authenticated;
grant execute on function public.admin_delete_game(uuid,uuid,jsonb,text) to service_role;
commit;
