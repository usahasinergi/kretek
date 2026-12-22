# Kretek Render Worker

This is the separate FFmpeg machine that performs long-form video rendering. GitHub Pages only hosts the web interface; it does not run FFmpeg jobs.

## Requirements
- Linux host or container service with enough disk space for source files and a large MP4 output.
- Docker.
- Stable network connection to the Supabase project.
- Keep the worker running continuously to poll the queue.

## Required environment secrets
- `SUPABASE_URL=https://vcvqtwpwlknpxyzfjyck.supabase.co`
- `SUPABASE_SERVICE_ROLE_KEY=<server-only secret from Supabase>`

Never put the service-role key in GitHub Pages, app.js, Android, or any public repository file. Set it only as a private environment secret on the render host.

## Run
Build the container from this directory:
`docker build -t kretek-render-worker .`

Run it with secrets supplied by the host's secret manager:
`docker run -d --restart unless-stopped --name kretek-render-worker -e SUPABASE_URL -e SUPABASE_SERVICE_ROLE_KEY kretek-render-worker`

Optional tuning:
- `POLL_MS` default 5000.
- `FFMPEG_PRESET` default veryfast (faster but larger output).
- `FFMPEG_CRF` default 23 (quality/size tradeoff).

## Job behavior
1. Poll the oldest row in `render_jobs` with status `queued`.
2. Download private MP3, thumbnail, and background clip from `kretek-media`.
3. Loop the short background and encode 1920x1080, 30fps MP4.
4. Stop at the requested duration and source audio end.
5. Upload output to the same private bucket and mark the job completed.
6. Mark failures with a readable error message.

Only one job is rendered at a time by this worker instance. For multiple parallel workers, add a database claim/locking RPC before scaling; do not start multiple identical pollers as-is.
