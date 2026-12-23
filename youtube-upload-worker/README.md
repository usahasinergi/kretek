# KRETEK YouTube Upload Worker

Dedicated Railway worker for YouTube uploads. It shares KRETEK's existing Supabase database, encrypted Google Drive connection, and encrypted YouTube connection. It does not render videos and does not create separate OAuth connections.

## Railway service

Set the service root directory to `/youtube-upload-worker`. Railway builds the included Dockerfile.

Required environment variables:
- `SUPABASE_URL`
- `SUPABASE_SECRET_KEY`
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `YOUTUBE_CLIENT_ID`
- `YOUTUBE_CLIENT_SECRET`
- `KRETEK_SERVER_SECRET` (same exact value as Vercel)

Optional:
- `POLL_MS` (default 5000)
- `WORKER_ID` (generated automatically if omitted)

The worker claims rows in `youtube_upload_sessions` using the restricted database RPC, streams video chunks from the user's Google Drive to the existing YouTube resumable upload URL, uploads the thumbnail, and updates the shared session, instrument, and publication records.
