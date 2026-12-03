begin;

-- Les anciens dossiers et leur revue restent disponibles ; aucun nouveau dépôt URL.
create or replace function public.distribution_submit_external(p_actor uuid,p_game uuid,p_revision uuid,p_url text,p_origin text,p_cover text default null)
returns uuid language plpgsql security invoker set search_path=pg_catalog,public as $$
begin
 raise exception using errcode='P0001',message='zip_required',hint='Soumettre un build HTML5 ZIP avec chibasko.json.';
end;
$$;
revoke all on function public.distribution_submit_external(uuid,uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.distribution_submit_external(uuid,uuid,uuid,text,text,text) to service_role;

-- Couvre aussi une ancienne implémentation serveur qui insérerait directement.
create function public.distribution_block_external_submission() returns trigger
language plpgsql security invoker set search_path=pg_catalog,public as $$
begin
 raise exception using errcode='P0001',message='zip_required',hint='Soumettre un build HTML5 ZIP avec chibasko.json.';
end;
$$;
revoke all on function public.distribution_block_external_submission() from public,anon,authenticated;
create trigger creator_external_submission_closed before insert on public.game_external_revisions
for each row execute function public.distribution_block_external_submission();

commit;
