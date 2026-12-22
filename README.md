# Kretek Studio

A new long-form instrumental video production workspace.

## Current architecture
- Static web frontend: GitHub Pages compatible.
- Supabase Auth: email/password accounts.
- Supabase Database: private per-user render queue.
- Supabase Storage: private user uploads (MP3, thumbnail, short background video).
- Render engine: separate server/worker integration. Never put render API secrets in browser JavaScript.
- Android app: native Android client planned to use the same Supabase project and render-job API.

## Supabase
Project: `vcvqtwpwlknpxyzfjyck`

Created:
- `public.render_jobs` with row-level security.
- Private Storage bucket `kretek-media`, scoped by user ID.

Frontend uses the Supabase publishable key. This key is intended for public clients; RLS protects user data. Never add a service-role/secret key to this repository.

## Publish website with GitHub Pages
1. Open repository Settings → Pages.
2. Under Build and deployment, choose Deploy from a branch.
3. Select `main` and folder `/ (root)`, then Save.
4. Wait for GitHub Pages to publish the site.

## Render engine integration still required
The frontend currently creates a secure queue record and stores source files. It does not claim to render video until a trusted server-side worker is connected.

The worker should:
1. Read queued jobs using a server-side credential kept only in worker secrets.
2. Download the three private source assets.
3. Loop the 6–11 second background clip and mux it with the MP3 for the selected exact duration.
4. Encode MP4, upload the finished output to the user's private storage path.
5. Update `render_jobs.status`, `progress`, `output_path`, `updated_at`, and `completed_at`.
6. On failure, set `status='failed'` and a safe `error_message`.

Recommended worker API contract:
- `POST /jobs` with `job_id` (authenticated server-to-server).
- `GET /jobs/:id` for worker status if asynchronous.
- Worker callback updates Supabase; never expose service-role credentials to the browser.

## Important duration behavior
The MP3 should match the selected duration (within one minute for initial validation). The short video background is looped to cover the full audio duration. The render worker should preserve the original audio and stop video at audio end.
