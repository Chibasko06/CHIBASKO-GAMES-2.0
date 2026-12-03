begin;
insert into auth.users(id) values ('ef403000-0000-4000-8000-000000000001'),('ef403000-0000-4000-8000-000000000002'),
 ('ef403000-0000-4000-8000-000000000099');
insert into public.admin_users(user_id) values ('ef403000-0000-4000-8000-000000000001');
insert into public.developer_contacts(user_id,first_name,last_name,contact_email,public_name) values ('ef403000-0000-4000-8000-000000000002','Owner','Fixture','owner-fixture@example.com','Studio');
do $$begin if exists(select 1 from pg_attribute where attrelid='public.developer_contacts'::regclass and attname='email_verified_at' and not attisdropped) then update public.developer_contacts set email_verified_at=now() where user_id='ef403000-0000-4000-8000-000000000002';end if;end $$;
insert into public.games(id,title,slug,game_url,game_type,is_published)
 values ('ef403000-0000-4000-8000-000000000003','Fixture external','fixture-closed-external','https://play.example.com/old','classic',false);
insert into public.games(id,title,slug,game_url,game_type,is_published)
 values ('ef403000-0000-4000-8000-000000000007','Fixture legacy','fixture-closed-legacy','https://html5.gamemonetize.com/fixture/','classic',true);
insert into public.game_developer_members(game_id,user_id,role)
 values ('ef403000-0000-4000-8000-000000000003','ef403000-0000-4000-8000-000000000002','owner');
insert into public.game_submissions(id,name_or_studio,email,game_title,demo_url,game_type,description)
 values ('ef403000-0000-4000-8000-000000000004','Fixture','fixture@example.com','Fixture external','https://play.example.com/new','classic','Fixture');
insert into public.game_external_revisions(id,submission_id,game_id,developer_id,submitted_url,submitted_origin)
 values ('ef403000-0000-4000-8000-000000000005','ef403000-0000-4000-8000-000000000004','ef403000-0000-4000-8000-000000000003','ef403000-0000-4000-8000-000000000002','https://play.example.com/new','https://play.example.com');
commit;
