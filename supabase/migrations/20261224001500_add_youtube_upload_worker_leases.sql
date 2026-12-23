alter table public.youtube_upload_sessions
  add column if not exists worker_id text,
  add column if not exists heartbeat_at timestamptz,
  add column if not exists attempts integer not null default 0,
  add column if not exists thumbnail_uploaded boolean not null default false;

create index if not exists youtube_upload_sessions_pending_idx
  on public.youtube_upload_sessions (created_at asc)
  where status = 'uploading';

create or replace function public.claim_next_youtube_upload(p_worker_id text)
returns setof public.youtube_upload_sessions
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
    select s.id
    from public.youtube_upload_sessions as s
    where s.status = 'uploading'
      and (
        s.worker_id is null
        or s.heartbeat_at is null
        or s.heartbeat_at < now() - interval '5 minutes'
      )
    order by s.created_at asc, s.id asc
    for update skip locked
    limit 1
  )
  update public.youtube_upload_sessions as s
  set worker_id = p_worker_id,
      heartbeat_at = now(),
      attempts = coalesce(s.attempts, 0) + 1,
      updated_at = now()
  from candidate
  where s.id = candidate.id
  returning s.*;
end;
$$;

revoke all on function public.claim_next_youtube_upload(text) from public, anon, authenticated;
grant execute on function public.claim_next_youtube_upload(text) to service_role;
