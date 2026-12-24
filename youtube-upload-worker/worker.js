import crypto from "node:crypto";

const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || "";
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || "";
const YOUTUBE_CLIENT_ID = GOOGLE_CLIENT_ID || process.env.YOUTUBE_CLIENT_ID;
const YOUTUBE_CLIENT_SECRET = GOOGLE_CLIENT_SECRET || process.env.YOUTUBE_CLIENT_SECRET;
const SERVER_SECRET = process.env.KRETEK_SERVER_SECRET || "";
const WORKER_ID = process.env.WORKER_ID || "railway-youtube-" + crypto.randomUUID();
const CHUNK_SIZE = 8 * 1024 * 1024;
const POLL_MS = Math.max(1500, Number(process.env.POLL_MS || 5000));

if (!SUPABASE_URL || !SUPABASE_SECRET_KEY || !GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET ||
    !YOUTUBE_CLIENT_ID || !YOUTUBE_CLIENT_SECRET || SERVER_SECRET.length < 32) {
  throw new Error("Missing required Railway environment variables for the KRETEK YouTube worker.");
}

const keyFor = (label) => crypto.createHmac("sha256", SERVER_SECRET).update("kretek:" + label).digest();

function decryptToken(row, label) {
  const decipher = crypto.createDecipheriv("aes-256-gcm", keyFor(label), Buffer.from(row.refresh_token_iv, "base64"));
  decipher.setAuthTag(Buffer.from(row.refresh_token_tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(row.refresh_token_ciphertext, "base64")),
    decipher.final()
  ]).toString("utf8");
}

async function db(path, options = {}) {
  const response = await fetch(SUPABASE_URL + "/rest/v1/" + path, {
    ...options,
    headers: {
      apikey: SUPABASE_SECRET_KEY,
      Authorization: "Bearer " + SUPABASE_SECRET_KEY,
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
  const body = await response.text();
  if (!response.ok) throw new Error("Supabase (" + response.status + "): " + body.slice(0, 500));
  return body ? JSON.parse(body) : null;
}

async function refreshGoogleToken(clientId, clientSecret, refreshToken) {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token"
    })
  });
  const tokens = await response.json().catch(() => ({}));
  if (!response.ok || !tokens.access_token) {
    throw new Error(tokens.error_description || tokens.error || "Google token refresh failed.");
  }
  return tokens.access_token;
}

async function getDriveAccessToken(userId) {
  const rows = await db("google_drive_connections?select=refresh_token_ciphertext,refresh_token_iv,refresh_token_tag&user_id=eq." + encodeURIComponent(userId));
  const connection = rows?.[0];
  if (!connection) throw new Error("Google Drive connection is missing for this account.");
  const refreshToken = decryptToken(connection, "drive-token-encryption");
  return refreshGoogleToken(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, refreshToken);
}

async function getYoutubeAccessToken(userId) {
  const rows = await db("youtube_connections?select=refresh_token_ciphertext,refresh_token_iv,refresh_token_tag,scopes&user_id=eq." + encodeURIComponent(userId));
  const connection = rows?.[0];
  if (!connection) throw new Error("YouTube connection is missing for this account.");
  if (!Array.isArray(connection.scopes) || !connection.scopes.includes("https://www.googleapis.com/auth/youtube.upload")) {
    throw new Error("YouTube upload permission is missing. Reconnect YouTube in KRETEK settings.");
  }
  const refreshToken = decryptToken(connection, "youtube-token-encryption");
  return refreshGoogleToken(YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, refreshToken);
}

async function patchSession(session, fields) {
  await db("youtube_upload_sessions?id=eq." + encodeURIComponent(session.id), {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ ...fields, updated_at: new Date().toISOString() })
  });
}

async function uploadThumbnail(session, driveToken, youtubeToken) {
  if (!session.thumbnail_drive_file_id) return false;
  const response = await fetch("https://www.googleapis.com/drive/v3/files/" +
    encodeURIComponent(session.thumbnail_drive_file_id) + "?alt=media", {
      headers: { Authorization: "Bearer " + driveToken }
    });
  if (!response.ok) throw new Error("Could not download the YouTube thumbnail from Google Drive (" + response.status + ").");
  const buffer = Buffer.from(await response.arrayBuffer());
  if (!buffer.length || buffer.length > 2 * 1024 * 1024) throw new Error("YouTube thumbnail must be no larger than 2 MB.");
  const mime = (response.headers.get("content-type") || "image/jpeg").split(";")[0].trim();
  if (!["image/jpeg", "image/png"].includes(mime)) throw new Error("YouTube thumbnail must be JPG or PNG.");
  const upload = await fetch("https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=" +
    encodeURIComponent(session.youtube_video_id) + "&uploadType=media", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + youtubeToken,
        "Content-Type": mime,
        "Content-Length": String(buffer.length)
      },
      body: buffer
    });
  if (!upload.ok) throw new Error("YouTube rejected the thumbnail: " + (await upload.text()).slice(0, 400));
  return true;
}

async function finishSession(session, videoId, thumbnailUploaded) {
  const youtubeUrl = "https://www.youtube.com/watch?v=" + videoId;
  await db("youtube_upload_sessions?id=eq." + encodeURIComponent(session.id), {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({
      next_offset: session.file_size,
      status: "completed",
      youtube_video_id: videoId,
      thumbnail_uploaded: thumbnailUploaded,
      last_error: null,
      worker_id: null,
      heartbeat_at: null,
      updated_at: new Date().toISOString()
    })
  });
  await db("youtube_publications?on_conflict=user_id,job_id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      user_id: session.user_id,
      job_id: session.job_id,
      youtube_video_id: videoId,
      title: session.title,
      privacy_status: session.privacy_status,
      youtube_url: youtubeUrl,
      tags: session.tags || [],
      scheduled_at: session.scheduled_at,
      publication_status: "scheduled"
    })
  });
  if (session.instrument_id) {
    await db("youtube_instruments?id=eq." + encodeURIComponent(session.instrument_id) +
      "&user_id=eq." + encodeURIComponent(session.user_id), {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({
          status: "scheduled",
          youtube_video_id: videoId,
          youtube_url: youtubeUrl,
          updated_at: new Date().toISOString()
        })
      });
  }
  console.log("Upload completed:", session.id, videoId, "thumbnail:", thumbnailUploaded);
}

async function processSession(session) {
  let heartbeat;
  try {
    const [driveToken, youtubeToken] = await Promise.all([
      getDriveAccessToken(session.user_id),
      getYoutubeAccessToken(session.user_id)
    ]);

    heartbeat = setInterval(() => {
      patchSession(session, { heartbeat_at: new Date().toISOString() })
        .catch(error => console.error("Upload heartbeat failed:", error.message));
    }, 30000);
    heartbeat.unref?.();

    const size = Number(session.file_size);
    let offset = Number(session.next_offset || 0);
    if (!Number.isSafeInteger(size) || size <= 0 || !Number.isSafeInteger(offset) || offset < 0 || offset >= size) {
      throw new Error("Invalid YouTube upload session size or offset.");
    }

    let videoId = session.youtube_video_id || null;
    while (offset < size && !videoId) {
      const end = Math.min(offset + CHUNK_SIZE, size) - 1;
      const source = await fetch("https://www.googleapis.com/drive/v3/files/" +
        encodeURIComponent(session.drive_file_id) + "?alt=media", {
          headers: {
            Authorization: "Bearer " + driveToken,
            Range: "bytes=" + offset + "-" + end
          }
        });
      if (source.status !== 206) {
        const detail = source.status === 200
          ? "Google Drive ignored the requested byte range."
          : (await source.text()).slice(0, 300);
        throw new Error("Google Drive download failed (" + source.status + "): " + detail);
      }
      const chunk = Buffer.from(await source.arrayBuffer());
      if (chunk.length !== end - offset + 1) throw new Error("Google Drive returned an incomplete video chunk.");

      const response = await fetch(session.upload_url, {
        method: "PUT",
        headers: {
          Authorization: "Bearer " + youtubeToken,
          "Content-Type": "video/mp4",
          "Content-Length": String(chunk.length),
          "Content-Range": "bytes " + offset + "-" + end + "/" + size
        },
        body: chunk
      });

      if (response.status === 308) {
        const range = response.headers.get("range");
        const match = range && range.match(/bytes=0-(\d+)/i);
        offset = match ? Number(match[1]) + 1 : end + 1;
        await patchSession(session, {
          next_offset: offset,
          heartbeat_at: new Date().toISOString(),
          last_error: null
        });
        continue;
      }

      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(result.error?.message || "YouTube upload failed (HTTP " + response.status + ").");
      }
      videoId = result.id;
      if (!videoId) throw new Error("YouTube did not return a video ID after upload.");
      session.youtube_video_id = videoId;
      offset = size;
      await patchSession(session, { next_offset: size, youtube_video_id: videoId });
    }

    if (!videoId) throw new Error("YouTube upload ended without a video ID.");
    session.youtube_video_id = videoId;
    let thumbnailUploaded = false;
    try {
      thumbnailUploaded = await uploadThumbnail(session, driveToken, youtubeToken);
    } catch (error) {
      console.error("Thumbnail upload failed:", session.id, error.message);
    }
    await finishSession(session, videoId, thumbnailUploaded);
  } catch (error) {
    console.error("YouTube upload failed:", session.id, error);
    const attempts = Number(session.attempts || 1);
    const finalFailure = attempts >= 3;
    await patchSession(session, {
      status: finalFailure ? "failed" : "uploading",
      worker_id: null,
      heartbeat_at: null,
      last_error: String(error.message || error).slice(0, 1000)
    }).catch(dbError => console.error("Could not persist upload error:", dbError.message));
    if (finalFailure && session.instrument_id) {
      await db("youtube_instruments?id=eq." + encodeURIComponent(session.instrument_id) +
        "&user_id=eq." + encodeURIComponent(session.user_id), {
          method: "PATCH",
          headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ status: "failed", updated_at: new Date().toISOString() })
        }).catch(dbError => console.error("Could not update instrument failure:", dbError.message));
    }
  } finally {
    if (heartbeat) clearInterval(heartbeat);
  }
}

async function claimNext() {
  const rows = await db("rpc/claim_next_youtube_upload", {
    method: "POST",
    body: JSON.stringify({ p_worker_id: WORKER_ID })
  });
  return Array.isArray(rows) ? rows[0] || null : null;
}

let stopping = false;
process.on("SIGTERM", () => { stopping = true; });
process.on("SIGINT", () => { stopping = true; });

const SECRET_FINGERPRINT = crypto.createHmac("sha256", SERVER_SECRET).update("kretek:diagnostic-fingerprint:v1").digest("hex").slice(0, 16);
console.log("KRETEK encryption diagnostic fingerprint:", SECRET_FINGERPRINT);
const OAUTH_CLIENT_ID_SOURCE = process.env.YOUTUBE_CLIENT_ID ? "YOUTUBE_CLIENT_ID" : "GOOGLE_CLIENT_ID";
const OAUTH_CLIENT_ID_FINGERPRINT = crypto.createHash("sha256")
  .update(YOUTUBE_CLIENT_ID).digest("hex").slice(0, 16);
console.log("KRETEK YouTube upload worker started:", WORKER_ID);
console.log("YouTube OAuth client diagnostic:", {
  source: OAUTH_CLIENT_ID_SOURCE,
  fingerprint: OAUTH_CLIENT_ID_FINGERPRINT
});
while (!stopping) {
  try {
    const session = await claimNext();
    if (session) {
      console.log("Claimed YouTube upload:", session.id, "offset:", session.next_offset, "/", session.file_size);
      await processSession(session);
    } else {
      await new Promise(resolve => setTimeout(resolve, POLL_MS));
    }
  } catch (error) {
    console.error("Worker loop error:", error.message);
    await new Promise(resolve => setTimeout(resolve, POLL_MS));
  }
}
console.log("KRETEK YouTube upload worker stopped.");
