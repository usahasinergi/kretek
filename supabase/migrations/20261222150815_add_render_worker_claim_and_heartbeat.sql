alter table public.render_jobs
  add column if not exists worker_id text,
  add column if not exists heartbeat_at timestamptz;

create index if not exists render_jobs_queued_created_at_idx
  on public.render_jobs (created_at asc)
  where status = 'queued';

create or replace function public.claim_next_render_job(p_worker_id text)
returns setof public.render_jobs
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if nullif(btrim(p_worker_id), '') is null then
    raise exception 'p_worker_id is required';
  end if;

  return query
  with candidate as (
    select j.id
    from public.render_jobs as j
    where j.status = 'queued'
    order by j.created_at asc, j.id asc
    for update skip locked
    limit 1
  )
  update public.render_jobs as j
  set status = 'processing',
      progress = greatest(j.progress, 1),
      worker_id = p_worker_id,
      heartbeat_at = now(),
      updated_at = now(),
      error_message = null
  from candidate
  where j.id = candidate.id
  returning j.*;
end;
$$;

revoke all on function public.claim_next_render_job(text) from public, anon, authenticated;
grant execute on function public.claim_next_render_job(text) to service_role;

create or replace function public.recover_stale_render_jobs(p_stale_minutes integer default 90)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  recovered_count integer;
begin
  update public.render_jobs
  set status = 'queued',
      progress = 0,
      worker_id = null,
      heartbeat_at = null,
      updated_at = now(),
      error_message = null
  where status = 'processing'
    and worker_id is not null
    and coalesce(heartbeat_at, updated_at) < now() - make_interval(mins => greatest(coalesce(p_stale_minutes, 90), 5));

  get diagnostics recovered_count = row_count;
  return recovered_count;
end;
$$;

revoke all on function public.recover_stale_render_jobs(integer) from public, anon, authenticated;
grant execute on function public.recover_stale_render_jobs(integer) to service_role;