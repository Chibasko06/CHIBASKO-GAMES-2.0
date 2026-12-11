begin;
set local lock_timeout='5s';

alter table public.games add column manual_publication_at timestamptz;
-- Les jeux déjà visibles ne sont pas notifiés rétroactivement.
update public.games set manual_publication_at=clock_timestamp() where is_published;
alter table public.game_submission_notifications add column game_id uuid references public.games(id) on delete cascade;
create unique index game_manual_publication_notification on public.game_submission_notifications(game_id) where event_key='manual-publication';
alter table public.game_submission_notifications drop constraint notification_subject;
alter table public.game_submission_notifications add constraint notification_subject check(
 (submission_id is not null and verification_id is null and game_id is null) or
 (submission_id is null and verification_id is not null and game_id is null and event_key='verify-email') or
 (submission_id is null and verification_id is null and game_id is not null and event_key='manual-publication'));

create function public.admin_developer_account_eligible(p_actor uuid,p_owner uuid,p_game uuid default null)
returns boolean language plpgsql stable security invoker set search_path='' as $$
begin
 perform public.account_assert_allowed(p_actor);
 if not exists(select 1 from public.admin_users where user_id=p_actor) then raise exception 'admin_required' using errcode='42501';end if;
 return exists(select 1 from public.profiles p join public.developer_contacts c on c.user_id=p.id where p.id=p_owner and c.email_verified_at is not null)
  or exists(select 1 from public.game_developer_members where game_id=p_game and user_id=p_owner and role='owner');
end $$;

create function public.distribution_queue_manual_publication(p_game uuid)
returns void language plpgsql security invoker set search_path='' as $$
declare g public.games; c public.developer_contacts;
begin
 select * into g from public.games where id=p_game for update;
 if not found or not g.is_published or g.manual_publication_at is not null then return;end if;
 -- Une première publication sans destinataire reste une publication, sans envoi différé au rattachement.
 update public.games set manual_publication_at=clock_timestamp() where id=p_game;
 if g.catalogue_source is not null then return;end if;
 -- Une seule confirmation par jeu ; les propriétaires historiques multiples restent inchangés.
 select d.* into c from public.game_developer_members m join public.developer_contacts d on d.user_id=m.user_id
 where m.game_id=p_game and m.role='owner' and d.email_verified_at is not null order by m.user_id limit 1 for share of d;
 if not found then return;end if;
 insert into public.game_submission_notifications(game_id,contact_snapshot,event_key,notification,developer_user_id,recipient_revision)
 values(g.id,public.distribution_contact_json(c),'manual-publication',jsonb_build_object('event','published','gameId',g.id,'recipient',c.contact_email,'reason',null,'publicSlug',g.slug,'title',g.title),c.user_id,c.email_revision)
 on conflict do nothing;
end $$;

create or replace function public.admin_game_owners(p_actor uuid,p_games uuid[])
returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
 perform public.account_assert_allowed(p_actor);
 if not exists(select 1 from public.admin_users where user_id=p_actor) then raise exception 'admin_required' using errcode='42501';end if;
 if coalesce(cardinality(p_games),0)>50 then raise exception 'invalid_games' using errcode='22023';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('gameId',m.game_id,'id',m.user_id,'username',p.username,'name',c.public_name,'eligible',c.email_verified_at is not null) order by m.game_id,m.user_id)
  from public.game_developer_members m left join public.profiles p on p.id=m.user_id left join public.developer_contacts c on c.user_id=m.user_id
  where m.game_id=any(p_games) and m.role='owner'),'[]'::jsonb);
end $$;

create or replace function public.admin_developer_accounts(p_actor uuid,p_search text default '')
returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
 perform public.account_assert_allowed(p_actor);
 if not exists(select 1 from public.admin_users where user_id=p_actor) then raise exception 'admin_required' using errcode='42501';end if;
 if p_search is null or length(p_search)>80 then raise exception 'invalid_search' using errcode='22023';end if;
 return coalesce((select jsonb_agg(to_jsonb(x) order by x.username,x.id) from (
  select p.id,p.username,coalesce(c.public_name,p.display_name) as name from public.profiles p join public.developer_contacts c on c.user_id=p.id
  where c.email_verified_at is not null and (strpos(lower(coalesce(p.username,'')),lower(btrim(p_search)))>0 or strpos(lower(coalesce(c.public_name,'')),lower(btrim(p_search)))>0
   or strpos(lower(coalesce(p.display_name,'')),lower(btrim(p_search)))>0)
  order by p.username,p.id limit 20
 ) x),'[]'::jsonb);
end $$;

create or replace function public.admin_save_game_assignment(p_actor uuid,p_game jsonb,p_categories uuid[],p_id uuid default null,p_expected_thumbnail text default null,p_assign boolean default false,p_owner uuid default null,p_expected_owners uuid[] default null)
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
   if not (p_owner=any(owners)) then
    perform user_id from public.developer_contacts where user_id=p_owner and email_verified_at is not null for share;
    if not found then raise exception 'developer_account_unverified' using errcode='22023';end if;
   end if;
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
 -- Le jeu et les propriétaires sont déjà sauvegardés ; la file devient visible au commit.
 if (result->'game'->>'is_published')::boolean and (p_id is null or not previous.is_published) then
  perform public.distribution_queue_manual_publication(game);
 end if;
 return result;
end $$;


-- Les anciens Workers gardent leur réservation historique, qui ignore les événements sans dossier.
create function public.distribution_claim_submission_email_events(p_submission uuid,p_manual boolean) returns jsonb
language plpgsql security invoker set search_path=pg_catalog,public as $$
declare n public.game_submission_notifications; result jsonb;
begin
 update public.game_submission_notifications set last_error='attention_required'
 where id in(select id from public.game_submission_notifications where verification_id is null and sent_at is null
 and (lease_until is null or lease_until<=now()) and (attempts>=8 or first_attempt_at<now()-interval '23 hours')
 and last_error is distinct from 'attention_required' order by created_at,id for update skip locked limit 100);
 select * into n from public.game_submission_notifications
 where verification_id is null and public.distribution_notification_recipient_allowed(id)
 and sent_at is null and last_error is distinct from 'attention_required' and attempts<8
 and (
  (p_manual and game_id is not null and developer_user_id is not null and not public.distribution_account_pending(developer_user_id))
  or exists(select 1 from public.game_submissions s
   left join public.game_build_uploads u on u.id=s.build_upload_id
   left join public.game_external_revisions r on r.submission_id=s.id
   where s.id=game_submission_notifications.submission_id and coalesce(u.created_by,r.developer_id) is not null
    and not public.distribution_account_pending(coalesce(u.created_by,r.developer_id))))
 and (first_attempt_at is null or first_attempt_at>now()-interval '23 hours')
 and next_attempt_at<=now() and (lease_until is null or lease_until<=now())
 and (p_submission is null or submission_id=p_submission)
 order by next_attempt_at,created_at,id for update skip locked limit 1;
 if not found then return null;end if;
 update public.game_submission_notifications set lease_token=gen_random_uuid(),lease_until=now()+interval '2 minutes',
 attempts=attempts+1,first_attempt_at=coalesce(first_attempt_at,now()) where id=n.id returning * into n;
 if n.game_id is not null then
  return jsonb_build_object('id',n.id,'lease',n.lease_token,'message',n.message,'contact',n.contact_snapshot,
   'title',n.notification->>'title','version',null,'kind','manual','uploadId',null,'externalRevisionId',null,
   'studio',n.contact_snapshot->>'publicName','notification',n.notification);
 end if;
 select jsonb_build_object('id',n.id,'lease',n.lease_token,'message',n.message,'contact',n.contact_snapshot,
  'title',s.game_title,'version',u.version,'kind',coalesce(s.submission_kind,'new'),'uploadId',u.id,
  'externalRevisionId',r.id,'studio',s.name_or_studio,'notification',n.notification)
 into result from public.game_submissions s left join public.game_build_uploads u on u.id=s.build_upload_id
 left join public.game_external_revisions r on r.submission_id=s.id where s.id=n.submission_id;
 return result;
end $$;

revoke all on function public.distribution_claim_submission_email_events(uuid,boolean) from public,anon,authenticated;
grant execute on function public.distribution_claim_submission_email_events(uuid,boolean) to service_role;

revoke all on function public.admin_developer_account_eligible(uuid,uuid,uuid),public.distribution_queue_manual_publication(uuid) from public,anon,authenticated;
grant execute on function public.admin_developer_account_eligible(uuid,uuid,uuid),public.distribution_queue_manual_publication(uuid) to service_role;
commit;
