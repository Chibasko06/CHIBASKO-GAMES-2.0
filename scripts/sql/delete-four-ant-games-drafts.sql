-- Suppression définitive des quatre jeux non publiés désignés et de leurs dossiers URL.
-- Exécution manuelle dans Supabase SQL Editor avec le rôle postgres.
-- Aucun compte, jeu homonyme publié ou fichier R2 n'est supprimé.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
create temporary table draft_cleanup_targets(id uuid primary key) on commit drop;
insert into draft_cleanup_targets values
 ('d417db7c-3cd8-44cf-ae9d-4c967f0d8984'),
 ('2b5e1afd-4c54-4cdb-a873-793ea502c49f'),
 ('d8c85dc2-9bd6-4d8f-b3d0-2c685a9ebe60'),
 ('274263f3-f339-4ad6-a4be-55feeef43ee2');
create temporary table draft_cleanup_revisions(id uuid primary key,submission_id uuid not null unique) on commit drop;
create temporary table draft_cleanup_plan(seq integer,table_name text primary key,predicate text not null) on commit drop;
insert into draft_cleanup_plan values
 (1,'game_submission_notifications','(r.submission_id in(select submission_id from pg_temp.draft_cleanup_revisions) or r.game_id in(select id from pg_temp.draft_cleanup_targets))'),
 (2,'game_external_review_events','r.revision_id in(select id from pg_temp.draft_cleanup_revisions)'),
 (3,'game_external_revisions','r.id in(select id from pg_temp.draft_cleanup_revisions)'),
 (4,'game_submissions','r.id in(select submission_id from pg_temp.draft_cleanup_revisions)'),
 (5,'game_submission_drafts','r.game_id in(select id from pg_temp.draft_cleanup_targets)'),
 (6,'game_categories','r.game_id in(select id from pg_temp.draft_cleanup_targets)'),
 (7,'game_developer_members','r.game_id in(select id from pg_temp.draft_cleanup_targets)'),
 (8,'game_developer_registrations','r.game_id in(select id from pg_temp.draft_cleanup_targets)'),
 (9,'games','r.id in(select id from pg_temp.draft_cleanup_targets)');
create temporary table draft_cleanup_counts(table_name text,deleted_rows bigint) on commit drop;
create temporary table draft_cleanup_games(id uuid,title text) on commit drop;

do $$
declare item record; edge record; total bigint; child_predicate text; parent_predicate text;
 expected_titles constant text[]:=array['STAR AGAINST THE DARK','SCARECROW SMASHER','BRIDGE STRESS TEST','WARSHIP WORKSHOP'];
begin
 if not exists(select 1 from pg_roles where rolname=current_user and (rolsuper or rolbypassrls)) then
  raise exception 'Exécuter avec un rôle SQL de maintenance autorisé à voir toutes les lignes';end if;
 -- Les verrous bornés protègent les sélections et empêchent l'ajout concurrent de FK.
 for item in select table_name from draft_cleanup_plan order by table_name loop
  execute format('lock table public.%I in share row exclusive mode',item.table_name);
 end loop;
 perform g.id from public.games g join draft_cleanup_targets t on t.id=g.id order by g.id for update of g;
 if (select count(*) from public.games g join draft_cleanup_targets t on t.id=g.id)<>4 then
  raise exception 'Les quatre identifiants doivent être présents : aucune suppression effectuée';end if;
 if exists(select 1 from public.games g join draft_cleanup_targets t on t.id=g.id where not(upper(btrim(g.title))=any(expected_titles)))
  or (select count(distinct upper(btrim(g.title))) from public.games g join draft_cleanup_targets t on t.id=g.id)<>4 then
  raise exception 'Les titres ne correspondent pas aux quatre jeux attendus';end if;
 if exists(select 1 from public.games g join draft_cleanup_targets t on t.id=g.id
  where g.is_published is distinct from false or g.active_version_id is not null or g.external_revision_id is not null
   or to_jsonb(g)->>'manual_publication_at' is not null) then
  raise exception 'Un jeu est publié, a une publication enregistrée ou une source validée : arrêt';end if;
 if exists(select 1 from public.game_build_uploads u join draft_cleanup_targets t on t.id=u.game_id)
  or exists(select 1 from public.game_versions v join draft_cleanup_targets t on t.id=v.game_id)
  or exists(select 1 from public.game_submission_drafts d join draft_cleanup_targets t on t.id=d.game_id where d.upload_id is not null) then
  raise exception 'Build ou upload à examiner avec ses fichiers R2 : arrêt';end if;
 insert into draft_cleanup_revisions select r.id,r.submission_id from public.game_external_revisions r join draft_cleanup_targets t on t.id=r.game_id;
 if exists(select 1 from public.game_submissions s join draft_cleanup_revisions r on r.submission_id=s.id where s.build_upload_id is not null) then
  raise exception 'Un dossier URL est lié à un build : arrêt';end if;
 if exists(select 1 from public.game_external_review_events e join draft_cleanup_revisions r on r.id=e.revision_id where e.action in('publish','suspend','withdraw')) then
  raise exception 'Une révision a un historique de publication : arrêt';end if;
 if exists(select 1 from public.game_submission_notifications n where
  (n.submission_id in(select submission_id from draft_cleanup_revisions) or n.game_id in(select id from draft_cleanup_targets))
  and n.lease_until>clock_timestamp()) then
  raise exception 'Une notification est en cours de traitement : attendre sa fin sans forcer la suppression';end if;

 -- Chaque FK est contrôlée sur les lignes réelles. Toute référence hors du plan
 -- est refusée, même avec CASCADE ou SET NULL : aucun effacement indirect imprévu.
 for edge in
  select fk.oid,n.nspname,c.relname,plan.predicate,
   string_agg(format('child.%I=parent.%I',ca.attname,pa.attname),' and ' order by k.ord) as join_sql,
   plan.table_name as parent_name
  from pg_constraint fk join pg_class c on c.oid=fk.conrelid join pg_namespace n on n.oid=c.relnamespace
  join draft_cleanup_plan plan on fk.confrelid=to_regclass('public.'||plan.table_name)
  cross join lateral unnest(fk.conkey,fk.confkey) with ordinality k(child_att,parent_att,ord)
  join pg_attribute ca on ca.attrelid=fk.conrelid and ca.attnum=k.child_att
  join pg_attribute pa on pa.attrelid=fk.confrelid and pa.attnum=k.parent_att
  where fk.contype='f' group by fk.oid,n.nspname,c.relname,plan.predicate,plan.table_name
 loop
  parent_predicate:=replace(edge.predicate,'r.','parent.');
  child_predicate:=null;
  if edge.nspname='public' then select replace(predicate,'r.','child.') into child_predicate from draft_cleanup_plan where table_name=edge.relname;end if;
  execute format('select count(*) from %I.%I child join public.%I parent on %s where (%s) and not coalesce((%s),false)',
   edge.nspname,edge.relname,edge.parent_name,edge.join_sql,parent_predicate,coalesce(child_predicate,'false')) into total;
  if total>0 then raise exception 'Dépendance hors périmètre : %.% (% lignes). Transaction annulée',edge.nspname,edge.relname,total;end if;
 end loop;
 if exists(select 1 from pg_trigger tr join pg_class c on c.oid=tr.tgrelid join pg_namespace n on n.oid=c.relnamespace
  join draft_cleanup_plan plan on plan.table_name=c.relname where n.nspname='public' and not tr.tgisinternal
   and tr.tgenabled<>'D' and (tr.tgtype::integer & 8)<>0) then
  raise exception 'Un déclencheur DELETE doit être examiné avant nettoyage';end if;

 insert into draft_cleanup_games select g.id,g.title from public.games g join draft_cleanup_targets t on t.id=g.id;
 for item in select * from draft_cleanup_plan order by seq loop
  execute format('with removed as(delete from public.%I r where %s returning 1) select count(*) from removed',item.table_name,item.predicate) into total;
  if item.table_name='games' and total<>4 then raise exception 'Les quatre suppressions ne sont pas confirmées';end if;
  insert into draft_cleanup_counts values(item.table_name,total);
 end loop;
end $$;
select id,title from draft_cleanup_games order by title;
select table_name,deleted_rows from draft_cleanup_counts order by table_name;
select not exists(select 1 from public.games g join draft_cleanup_targets t on t.id=g.id) as quatre_jeux_supprimes;
commit;
