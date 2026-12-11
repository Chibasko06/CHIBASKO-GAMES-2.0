-- Lecture seule. Un résultat JSON unique pour afficher tous les contrôles dans SQL Editor.
begin transaction read only;
set local statement_timeout='30s';
with recursive targets(id) as (values
 ('d417db7c-3cd8-44cf-ae9d-4c967f0d8984'::uuid),
 ('2b5e1afd-4c54-4cdb-a873-793ea502c49f'::uuid),
 ('d8c85dc2-9bd6-4d8f-b3d0-2c685a9ebe60'::uuid),
 ('274263f3-f339-4ad6-a4be-55feeef43ee2'::uuid)),
relations(oid) as (
 select 'public.games'::regclass::oid union
 select c.conrelid from pg_constraint c join relations r on c.confrelid=r.oid where c.contype='f'
), games_to_inspect as (
 select g.id,g.title,g.slug,t.id is not null as cible_a_supprimer,g.is_published,g.active_version_id,g.external_revision_id,
  to_jsonb(g)->>'manual_publication_at' as publication_enregistree,
  g.thumbnail_url is not null as miniature_a_examiner,
  (select count(*) from public.game_build_uploads u where u.game_id=g.id) as uploads_r2,
  (select count(*) from public.game_versions v where v.game_id=g.id) as versions_r2,
  (select count(*) from public.game_external_revisions r where r.game_id=g.id) as revisions_url
 from public.games g left join targets t on t.id=g.id
 where t.id is not null or upper(btrim(g.title)) in('STAR AGAINST THE DARK','SCARECROW SMASHER','BRIDGE STRESS TEST','WARSHIP WORKSHOP')
), revisions_to_inspect as (
 select r.id,r.game_id,r.submission_id,s.status,
  (select jsonb_agg(e.action order by e.id) from public.game_external_review_events e where e.revision_id=r.id) as decisions,
  (select count(*) from public.game_submission_notifications n where n.submission_id=s.id) as notifications,
  exists(select 1 from public.game_submission_notifications n where n.submission_id=s.id and n.lease_until>clock_timestamp()) as notification_en_cours
 from public.game_external_revisions r join targets t on t.id=r.game_id join public.game_submissions s on s.id=r.submission_id
)
select jsonb_build_object(
 'jeux',coalesce((select jsonb_agg(to_jsonb(g) order by g.title,g.id) from games_to_inspect g),'[]'::jsonb),
 'revisions_url',coalesce((select jsonb_agg(to_jsonb(r) order by r.game_id,r.id) from revisions_to_inspect r),'[]'::jsonb),
 'contraintes',coalesce((select jsonb_agg(jsonb_build_object('nom',c.conname,'table',c.conrelid::regclass::text,'parent',c.confrelid::regclass::text,'definition',pg_get_constraintdef(c.oid)) order by c.conname)
 from pg_constraint c where c.contype='f' and c.confrelid in(select oid from relations)),'[]'::jsonb)
) as inventaire_quatre_jeux;
commit;
