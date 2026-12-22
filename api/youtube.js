const crypto = require("crypto");
const yt = require("./_lib/youtube");
const { getDriveAccessToken } = require("./_lib/google-drive");
const { json, configOk, requireUser, supabaseRest, hashState, encryptRefreshToken, getYoutubeAccessToken, redirect, CLIENT_ID, CLIENT_SECRET, REDIRECT_URI, SCOPES } = yt;

const CHUNK_SIZE = 8 * 1024 * 1024;
const APP_BASE_URL = (process.env.APP_BASE_URL || "https://kretek.vercel.app").replace(/\/$/, "");

async function callback(req, res) {
  if (req.query.error) return redirect(res, "error", req.query.error);
  const code = typeof req.query.code === "string" ? req.query.code : "";
  const state = typeof req.query.state === "string" ? req.query.state : "";
  if (!code || !state) return redirect(res, "error", "missing_code_or_state");
  try {
    const stateHash = hashState(state);
    const rows = await supabaseRest("youtube_oauth_states?select=user_id,expires_at&state_hash=eq." + encodeURIComponent(stateHash));
    const stateRow = rows?.[0];
    await supabaseRest("youtube_oauth_states?state_hash=eq." + encodeURIComponent(stateHash), { method: "DELETE" });
    if (!stateRow || new Date(stateRow.expires_at).getTime() < Date.now()) return redirect(res, "error", "state_invalid_or_expired");
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code, client_id: CLIENT_ID, client_secret: CLIENT_SECRET, redirect_uri: REDIRECT_URI, grant_type: "authorization_code" })
    });
    const tokens = await tokenResponse.json();
    if (!tokenResponse.ok || !tokens.access_token) return redirect(res, "error", tokens.error_description || tokens.error || "google_token_exchange_failed");
    if (!tokens.refresh_token) return redirect(res, "error", "refresh_token_missing_revoke_old_consent_and_retry");
    const [channelResponse, profileResponse] = await Promise.all([
      fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", { headers: { Authorization: "Bearer " + tokens.access_token } }),
      fetch("https://www.googleapis.com/oauth2/v2/userinfo", { headers: { Authorization: "Bearer " + tokens.access_token } })
    ]);
    const channelData = await channelResponse.json();
    const profile = await profileResponse.json().catch(() => ({}));
    const channel = channelData.items?.[0];
    if (!channel?.id) return redirect(res, "error", channelData.error?.message || "youtube_channel_not_found");
    const encrypted = encryptRefreshToken(tokens.refresh_token);
    const now = new Date().toISOString();
    await supabaseRest("youtube_connections?on_conflict=user_id", {
      method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({
        user_id: stateRow.user_id, google_email: profile.email || null,
        channel_id: channel.id, channel_title: channel.snippet?.title || null,
        channel_handle: channel.snippet?.customUrl || null, ...encrypted,
        scopes: SCOPES, connected_at: now, updated_at: now
      })
    });
    return redirect(res, "connected");
  } catch (error) {
    console.error("YouTube OAuth callback failed", error);
    return redirect(res, "error", error.message || "callback_failed");
  }
}

async function status(req, res) {
  if (req.method !== "GET") return json(res, 405, { error: "Method tidak diizinkan." });
  const user = await requireUser(req);
  const rows = await supabaseRest("youtube_connections?select=google_email,channel_id,channel_title,channel_handle,connected_at&user_id=eq." + encodeURIComponent(user.id));
  const row = rows?.[0];
  return json(res, 200, { connected: !!row, email: row?.google_email || null, channelId: row?.channel_id || null, channelTitle: row?.channel_title || null, channelHandle: row?.channel_handle || null, connectedAt: row?.connected_at || null });
}

async function start(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "Method tidak diizinkan." });
  const user = await requireUser(req);
  const state = crypto.randomBytes(36).toString("base64url");
  await supabaseRest("youtube_oauth_states", {
    method: "POST", headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ state_hash: hashState(state), user_id: user.id, expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString() })
  });
  const params = new URLSearchParams({
    client_id: CLIENT_ID, redirect_uri: REDIRECT_URI, response_type: "code",
    scope: SCOPES.join(" "), access_type: "offline", prompt: "consent",
    include_granted_scopes: "true", state
  });
  return json(res, 200, { authUrl: "https://accounts.google.com/o/oauth2/v2/auth?" + params.toString() });
}

async function disconnect(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "Method tidak diizinkan." });
  const user = await requireUser(req);
  await supabaseRest("youtube_connections?user_id=eq." + encodeURIComponent(user.id), { method: "DELETE" });
  return json(res, 200, { disconnected: true });
}

async function uploadStart(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "Method tidak diizinkan." });
  const user = await requireUser(req);
  const body = typeof req.body === "object" && req.body ? req.body : {};
  const jobId = String(body.jobId || "");
  if (!jobId) return json(res, 400, { error: "Pilih video jadi terlebih dahulu." });
  const jobs = await supabaseRest("render_jobs?select=id,title,status,output_path&user_id=eq." + encodeURIComponent(user.id) + "&id=eq." + encodeURIComponent(jobId));
  const job = jobs?.[0];
  if (!job || job.status !== "completed" || !job.output_path?.startsWith("gdrive:")) return json(res, 404, { error: "Video jadi tidak ditemukan atau file belum tersimpan di Google Drive." });
  const instruments = await supabaseRest("youtube_instruments?select=id,title,description,tags,thumbnail_path,scheduled_at,status&user_id=eq." + encodeURIComponent(user.id) + "&job_id=eq." + encodeURIComponent(jobId));
  const instrument = instruments?.[0];
  if (!instrument) return json(res, 409, { error: "Buat dan simpan Instrumen YouTube terlebih dahulu." });
  if (instrument.status !== "draft" && instrument.status !== "failed") return json(res, 409, { error: "Instrumen ini sudah diproses ke YouTube." });
  const title = String(instrument.title || "").trim().slice(0, 100);
  const description = String(instrument.description || "").trim().slice(0, 5000);
  const tags = Array.isArray(instrument.tags) ? instrument.tags.filter(tag => typeof tag === "string").slice(0,30) : [];
  const scheduledAt = new Date(instrument.scheduled_at);
  if (!title || Number.isNaN(scheduledAt.getTime()) || scheduledAt.getTime() <= Date.now()) return json(res, 400, { error: "Judul dan jadwal tayang mendatang harus disimpan pada instrumen." });
  const [{ accessToken: youtubeToken }, { accessToken: driveToken }] = await Promise.all([getYoutubeAccessToken(user.id), getDriveAccessToken(user.id)]);
  const driveFileId = job.output_path.slice(7);
  const thumbnailPath=String(instrument.thumbnail_path||job.thumbnail_path||"");
  if(!thumbnailPath.startsWith("gdrive:"))throw new Error("Thumbnail harus tersimpan di Google Drive sebelum upload.");
  const thumbnailDriveFileId=thumbnailPath.slice(7);
  const thumbnailMetaResponse=await fetch("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(thumbnailDriveFileId)+"?fields=id,name,size,mimeType",{headers:{Authorization:"Bearer "+driveToken}});
  const thumbnailMeta=await thumbnailMetaResponse.json();
  if(!thumbnailMetaResponse.ok)throw new Error(thumbnailMeta.error?.message||"Tidak dapat membaca thumbnail dari Google Drive.");
  if(!["image/jpeg","image/png"].includes(thumbnailMeta.mimeType)||Number(thumbnailMeta.size)>2*1024*1024)throw new Error("Thumbnail YouTube harus JPG atau PNG dengan ukuran maksimal 2 MB.");
  const metadataResponse = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(driveFileId) + "?fields=id,name,size,mimeType", { headers: { Authorization: "Bearer " + driveToken } });
  const metadata = await metadataResponse.json();
  if (!metadataResponse.ok) throw new Error(metadata.error?.message || "Tidak dapat membaca file video di Google Drive.");
  const fileSize = Number(metadata.size);
  if (!Number.isSafeInteger(fileSize) || fileSize <= 0) throw new Error("Ukuran file video tidak valid.");
  const initResponse = await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
    method: "POST",
    headers: { Authorization: "Bearer " + youtubeToken, "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Length": String(fileSize), "X-Upload-Content-Type": metadata.mimeType || "video/mp4" },
    body: JSON.stringify({ snippet: { title, description, tags, categoryId: "10" }, status: { privacyStatus: "private", publishAt: scheduledAt.toISOString(), selfDeclaredMadeForKids: false } })
  });
  if (!initResponse.ok) throw new Error("YouTube tidak dapat menyiapkan upload (" + initResponse.status + "): " + (await initResponse.text()).slice(0, 400));
  const uploadUrl = initResponse.headers.get("location");
  if (!uploadUrl) throw new Error("YouTube tidak mengembalikan alamat upload.");
  const sessions = await supabaseRest("youtube_upload_sessions", {
    method: "POST", headers: { Prefer: "return=representation" },
    body: JSON.stringify({ user_id: user.id, job_id: job.id, instrument_id: instrument.id, drive_file_id: driveFileId, thumbnail_drive_file_id: thumbnailDriveFileId, upload_url: uploadUrl, file_size: fileSize, next_offset: 0, title, description, tags, scheduled_at: scheduledAt.toISOString(), privacy_status: "private", status: "uploading" })
  });
  const session = sessions?.[0];
  if (!session?.id) throw new Error("Sesi upload tidak berhasil disimpan.");
  await supabaseRest("youtube_instruments?id=eq." + encodeURIComponent(instrument.id) + "&user_id=eq." + encodeURIComponent(user.id), { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ status: "uploading", updated_at: new Date().toISOString() }) });
  return json(res, 200, { sessionId: session.id, fileSize, title, scheduledAt: scheduledAt.toISOString() });
}

async function uploadChunk(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "Method tidak diizinkan." });
  const user = await requireUser(req);
  const body = typeof req.body === "object" && req.body ? req.body : {};
  const sessionId = String(body.sessionId || "");
  if (!sessionId) return json(res, 400, { error: "Sesi upload tidak ditemukan." });
  const rows = await supabaseRest("youtube_upload_sessions?select=*&id=eq." + encodeURIComponent(sessionId) + "&user_id=eq." + encodeURIComponent(user.id));
  const session = rows?.[0];
  if (!session) return json(res, 404, { error: "Sesi upload tidak ditemukan." });
  if (session.status === "completed") return json(res, 200, { completed: true, videoId: session.youtube_video_id, youtubeUrl: "https://www.youtube.com/watch?v=" + session.youtube_video_id, progress: 100 });
  const start = Number(session.next_offset), size = Number(session.file_size);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(size) || start < 0 || start >= size) return json(res, 409, { error: "Posisi upload tidak valid." });
  const end = Math.min(start + CHUNK_SIZE, size) - 1;
  const [{ accessToken: youtubeToken }, { accessToken: driveToken }] = await Promise.all([getYoutubeAccessToken(user.id), getDriveAccessToken(user.id)]);
  const sourceResponse = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(session.drive_file_id) + "?alt=media", {
    headers: { Authorization: "Bearer " + driveToken, Range: "bytes=" + start + "-" + end }
  });
  if (sourceResponse.status !== 206) {
    const detail = sourceResponse.status === 200 ? "Google Drive mengabaikan permintaan potongan file." : (await sourceResponse.text()).slice(0, 300);
    throw new Error("Gagal mengambil potongan video dari Google Drive (" + sourceResponse.status + "): " + detail);
  }
  const chunk = Buffer.from(await sourceResponse.arrayBuffer());
  if (chunk.length !== end - start + 1) throw new Error("Ukuran potongan video tidak sesuai.");
  const uploadResponse = await fetch(session.upload_url, {
    method: "PUT",
    headers: { "Content-Type": "video/mp4", "Content-Length": String(chunk.length), "Content-Range": "bytes " + start + "-" + end + "/" + size, Authorization: "Bearer " + youtubeToken },
    body: chunk
  });
  if (uploadResponse.status === 308) {
    const nextOffset = end + 1;
    await supabaseRest("youtube_upload_sessions?id=eq." + encodeURIComponent(session.id) + "&user_id=eq." + encodeURIComponent(user.id), {
      method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ next_offset: nextOffset, updated_at: new Date().toISOString() })
    });
    return json(res, 200, { completed: false, progress: Math.floor(nextOffset / size * 100), uploadedBytes: nextOffset, totalBytes: size });
  }
  const result = await uploadResponse.json().catch(() => ({}));
  if (!uploadResponse.ok) throw new Error(result.error?.message || "YouTube gagal menerima potongan video (HTTP " + uploadResponse.status + ").");
  const videoId = result.id;
  if (!videoId) throw new Error("YouTube tidak mengembalikan ID video setelah upload.");
  const youtubeUrl = "https://www.youtube.com/watch?v=" + videoId;
  let thumbnailUploaded=false;
  try{
    const thumbResponse=await fetch("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(session.thumbnail_drive_file_id)+"?alt=media",{headers:{Authorization:"Bearer "+driveToken}});
    if(!thumbResponse.ok)throw new Error("Google Drive gagal mengirim file thumbnail.");
    const thumbBuffer=Buffer.from(await thumbResponse.arrayBuffer());
    if(thumbBuffer.length>2*1024*1024)throw new Error("Thumbnail melebihi batas 2 MB.");
    const thumbMime=thumbResponse.headers.get("content-type")||"image/jpeg";
    if(!["image/jpeg","image/png"].includes(thumbMime))throw new Error("Format thumbnail YouTube harus JPG atau PNG.");
    const thumbUpload=await fetch("https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId="+encodeURIComponent(videoId)+"&uploadType=media",{
      method:"POST",headers:{Authorization:"Bearer "+youtubeToken,"Content-Type":thumbMime,"Content-Length":String(thumbBuffer.length)},body:thumbBuffer
    });
    if(!thumbUpload.ok)throw new Error((await thumbUpload.text()).slice(0,250));
    thumbnailUploaded=true;
  }catch(thumbnailError){console.error("YouTube thumbnail upload failed",thumbnailError);}
  await supabaseRest("youtube_upload_sessions?id=eq." + encodeURIComponent(session.id) + "&user_id=eq." + encodeURIComponent(user.id), {
    method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ next_offset: size, status: "completed", youtube_video_id: videoId, updated_at: new Date().toISOString() })
  });
  await supabaseRest("youtube_publications?on_conflict=user_id,job_id", {
    method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ user_id: user.id, job_id: session.job_id, youtube_video_id: videoId, title: session.title, privacy_status: session.privacy_status, youtube_url: youtubeUrl, tags: session.tags || [], scheduled_at: session.scheduled_at, publication_status: "scheduled" })
  });
  if (session.instrument_id) await supabaseRest("youtube_instruments?id=eq." + encodeURIComponent(session.instrument_id) + "&user_id=eq." + encodeURIComponent(user.id), { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ status: "scheduled", youtube_video_id: videoId, youtube_url: youtubeUrl, updated_at: new Date().toISOString() }) });
  return json(res, 200, { completed: true, progress: 100, videoId, youtubeUrl, scheduledAt: session.scheduled_at, thumbnailUploaded });
}

module.exports = async function handler(req, res) {
  const action = typeof req.query.action === "string" ? req.query.action : "";
  if (!configOk()) {
    if (action === "callback") return redirect(res, "error", "youtube_configuration_missing");
    return json(res, 503, { error: "Konfigurasi koneksi YouTube belum lengkap." });
  }
  try {
    if (req.method === "GET" && (req.query.code || req.query.error)) return callback(req, res);
    if (action === "status") return await status(req, res);
    if (action === "start") return await start(req, res);
    if (action === "disconnect") return await disconnect(req, res);
    if (action === "upload-start") return await uploadStart(req, res);
    if (action === "upload-chunk") return await uploadChunk(req, res);
    return json(res, 404, { error: "Aksi YouTube tidak dikenal." });
  } catch (error) {
    console.error("YouTube API error (" + action + ")", error);
    return json(res, error.statusCode || 500, { error: error.message || "Permintaan YouTube gagal." });
  }
};
