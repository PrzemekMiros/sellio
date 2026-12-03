-- Run only after all application functions have been rolled back.
-- Preserve app_records and its data for reconciliation/recovery.
drop trigger if exists stores_cleanup_app_records on public.stores;
drop function if exists public.cleanup_store_app_records();
drop function if exists public.write_app_record(text,text,jsonb,boolean,uuid);
drop function if exists public.list_app_records(text,text,text,integer);
revoke all on public.app_records from service_role;
