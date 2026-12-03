begin transaction read only;
set local statement_timeout='5s';
select jsonb_build_object(
 'closed_rpc',coalesce((select position('zip_required' in prosrc)>0 from pg_proc where oid=to_regprocedure('public.distribution_submit_external(uuid,uuid,uuid,text,text,text)')),false),
 'insert_guard',exists(select 1 from pg_trigger where tgrelid='public.game_external_revisions'::regclass and tgname='creator_external_submission_closed' and tgenabled='O'),
 'browser_access',(select jsonb_agg(jsonb_build_object('role',r,'rpc_execute',has_function_privilege(r,'public.distribution_submit_external(uuid,uuid,uuid,text,text,text)','EXECUTE'),'revision_insert',has_table_privilege(r,'public.game_external_revisions','INSERT'),'submission_insert',has_table_privilege(r,'public.game_submissions','INSERT'))) from unnest(array['anon','authenticated']) r),
 'historical_revisions',(select count(*) from public.game_external_revisions)
) as creator_zip_postflight;
rollback;
