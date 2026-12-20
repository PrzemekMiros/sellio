begin;
-- Preserve unknown and retryable operations. Only terminal private snapshots expire.
create function public.prune_operation_inputs() returns jsonb
language plpgsql security invoker set search_path=public as $$
declare staged bigint; inputs bigint;
begin
  update jobs j set retry_safe=false,error_code='input_expired'
    where j.status='failed' and j.updated_at<clock_timestamp()-interval '7 days'
    and exists(select 1 from catalog_import_items s where s.job_id=j.id);
  delete from catalog_import_items s using jobs j where s.job_id=j.id
    and j.status in ('succeeded','failed') and j.updated_at<clock_timestamp()-interval '7 days';
  get diagnostics staged=row_count;
  update jobs j set retry_safe=false,error_code=case when status='failed' then 'input_expired' else error_code end
    where j.status in ('succeeded','failed') and j.updated_at<clock_timestamp()-interval '90 days'
    and exists(select 1 from job_inputs i where i.job_id=j.id);
  delete from job_inputs i using jobs j where i.job_id=j.id
    and j.status in ('succeeded','failed') and j.updated_at<clock_timestamp()-interval '90 days';
  get diagnostics inputs=row_count;
  return jsonb_build_object('staging',staged,'privateInputs',inputs);
end $$;
revoke all on function public.prune_operation_inputs() from public,anon,authenticated;
grant execute on function public.prune_operation_inputs() to service_role;
commit;
