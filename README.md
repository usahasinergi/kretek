# Kretek Studio

Kretek is a private long-form instrumental video production workspace.

## Current architecture
- Vercel: browser app and private serverless Google Drive OAuth/API routes.
- Supabase Auth: email/password sign-in for the single owner.
- Supabase Database: render queue and encrypted Google Drive connection metadata.
- Personal Google Drive: source MP3, thumbnail, short background clip, and finished MP4.
- Existing render machine: FFmpeg worker; no new VPS is required.
- Android app: native client can use the same account and job records.

## Google Drive folders
The app creates and remembers these folders in the connected Google Drive:
- `Kretek/Audio`
- `Kretek/Thumbnail`
- `Kretek/Video Latar`
- `Kretek/Video Jadi`

The browser requests a resumable upload session from Vercel, then uploads the media directly to Google Drive. OAuth refresh tokens remain encrypted in Supabase and are never sent to the browser.

## Vercel environment variables
Set these server-side variables for Production, Preview, and Development:
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `GOOGLE_REDIRECT_URI` = `https://kretek.vercel.app/api/google-drive/callback`
- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SECRET_KEY`
- `KRETEK_SERVER_SECRET` (at least 32 characters)

Never commit secret values to GitHub or expose them in browser code.

## Existing render machine environment
The worker in `render-worker/` needs these environment variables on the machine/container that runs FFmpeg:
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `KRETEK_SERVER_SECRET` — must be exactly the same value configured in Vercel.
Optional:
- `POLL_MS` (defaults to 5000)
- `FFMPEG_PRESET` (defaults to `veryfast`)
- `FFMPEG_CRF` (defaults to `23`)

After setting these values, rebuild/restart the existing worker container so it reads the new environment. The worker downloads source files from Drive, loops the short background video, renders the selected duration, and uploads the finished MP4 into `Kretek/Video Jadi`.

## Render worker
Build from the `render-worker/` directory using its Dockerfile. The machine must have enough free disk space for the temporary render output and enough time to finish the selected duration. The worker updates `render_jobs.status`, `progress`, `output_path`, `completed_at`, and `error_message`.

## Security
- Supabase publishable key is used only by the browser; RLS protects owner data.
- Supabase secret/service-role keys remain server-side.
- Google refresh tokens are encrypted with AES-256-GCM using `KRETEK_SERVER_SECRET`.
- Never paste secret values into GitHub, screenshots, or chat.
