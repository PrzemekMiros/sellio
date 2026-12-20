-- Run only against an isolated test database after applying migrations.
begin;
insert into auth.users(id,email) values
 ('10000000-0000-0000-0000-000000000001','delete@example.com'),
 ('20000000-0000-0000-0000-000000000002','keep@example.com');
insert into public.organizations(id,name) values
 ('10000000-0000-0000-0000-000000000011','Delete'),
 ('20000000-0000-0000-0000-000000000022','Keep');
insert into public.organization_members(organization_id,user_id,role) values
 ('10000000-0000-0000-0000-000000000011','10000000-0000-0000-0000-000000000001','owner'),
 ('20000000-0000-0000-0000-000000000022','20000000-0000-0000-0000-000000000002','owner');
insert into public.stores(organization_id,provider,name,external_id) values
 ('10000000-0000-0000-0000-000000000011','woocommerce','Delete','delete-store'),
 ('20000000-0000-0000-0000-000000000022','woocommerce','Keep','keep-store');
insert into public.app_records(namespace,record_key,payload) values
 ('sellio-ai','responder:10000000-0000-0000-0000-000000000001','{}'),
 ('sellio-connector','packing:store:delete-store','{}'),
 ('sellio-connector','packing:allegro:10000000-0000-0000-0000-000000000001:seller-A','{}'),
 ('sellio-connector','store:delete-store','{}'),
 ('sellio-connector','product:delete-store:1','{}'),
 ('sellio-connector','event:test-delete','{"store_id":"delete-store"}'),
 ('sellio-connector','allegro-publication:10000000-0000-0000-0000-000000000001:delete-store:1','{}'),
 ('sellio-connector','allegro-template:10000000-0000-0000-0000-000000000001:template','{}'),
 ('sellio-ai','settings:10000000-0000-0000-0000-000000000001','{}'),
 ('sellio-allegro','account:10000000-0000-0000-0000-000000000001','{}'),
 ('sellio-ebay','state:pending-delete','{"userId":"10000000-0000-0000-0000-000000000001"}'),
 ('sellio-connector','product:keep-store:1','{}'),
 ('sellio-allegro','account:20000000-0000-0000-0000-000000000002','{}');

insert into public.app_records(namespace,record_key,payload) values
 ('sellio-allegro','order:10000000-0000-0000-0000-000000000001:legacy','{}'),
 ('sellio-allegro','order:10000000-0000-0000-0000-000000000001:seller-A:order-1','{}'),
 ('sellio-allegro','order:10000000-0000-0000-0000-000000000001:seller-B:order-2','{}'),
 ('sellio-allegro','sync:10000000-0000-0000-0000-000000000001','{}'),
 ('sellio-allegro','sync:10000000-0000-0000-0000-000000000001:seller-B','{}'),
 ('sellio-connector','allegro-offer-source:10000000-0000-0000-0000-000000000001:offer-1','{}'),
 ('sellio-connector','allegro-hidden-ended:10000000-0000-0000-0000-000000000001:987','{"id":"987","hiddenAt":"2026-12-20"}'),
 ('sellio-connector','allegro-hidden-ended:20000000-0000-0000-0000-000000000002:987','{"id":"987"}'),
 ('sellio-connector','allegro-pending:10000000-0000-0000-0000-000000000001:offer-1','{}'),
 ('sellio-mailboxes','mailbox:10000000-0000-0000-0000-000000000001','{}'),
 ('sellio-mailboxes','mailbox:20000000-0000-0000-0000-000000000002','{}'),
 ('sellio-activity','user:10000000-0000-0000-0000-000000000001:event:old','{}'),
 ('sellio-activity','user:20000000-0000-0000-0000-000000000002:event:keep','{}'),
 ('sellio-allegro','order:20000000-0000-0000-0000-000000000002:seller-C:keep','{}'),
 ('sellio-allegro','sync:20000000-0000-0000-0000-000000000002:seller-C','{}');

-- Another member blocks deletion, including all cleanup side effects.
insert into public.organization_members(organization_id,user_id,role) values
 ('10000000-0000-0000-0000-000000000011','20000000-0000-0000-0000-000000000002','member');
do $$ begin
  begin
    delete from auth.users where id='10000000-0000-0000-0000-000000000001';
    raise exception 'TEST: deletion should have been rejected';
  exception when raise_exception then
    if sqlerrm <> 'Remove other organization members before deleting the owner' then raise; end if;
  end;
  if (select count(*) from public.app_records) <> 28 then raise exception 'TEST: data changed after blocked deletion'; end if;
end $$;
delete from public.organization_members where organization_id='10000000-0000-0000-0000-000000000011' and role='member';

-- Simulate an Auth FK that prevents deletion after BEFORE DELETE cleanup.
create table public.test_account_dependency(user_id uuid references auth.users(id));
insert into public.test_account_dependency values ('10000000-0000-0000-0000-000000000001');
do $$ begin
  begin
    delete from auth.users where id='10000000-0000-0000-0000-000000000001';
    raise exception 'TEST: foreign key should block deletion';
  exception when foreign_key_violation then null;
  end;
  if (select count(*) from public.app_records) <> 28 then raise exception 'TEST: cleanup was not rolled back'; end if;
  if not exists(select 1 from public.organizations where name='Delete') then raise exception 'TEST: organization lost after rollback'; end if;
end $$;
drop table public.test_account_dependency;
delete from auth.users where id='10000000-0000-0000-0000-000000000001';
do $$ begin
  if not public.account_deletion_ready_v2() then raise exception 'TEST: migration not ready'; end if;
  if (select count(*) from public.app_records) <> 7 then raise exception 'TEST: incorrect record cleanup'; end if;
  if exists(select 1 from public.organizations where name='Delete') then raise exception 'TEST: organization remains'; end if;
  if not exists(select 1 from auth.users where email='keep@example.com') then raise exception 'TEST: other account deleted'; end if;
  if not exists(select 1 from public.stores where external_id='keep-store') then raise exception 'TEST: other store deleted'; end if;
end $$;
rollback;
