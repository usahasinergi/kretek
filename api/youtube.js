const crypto = require("crypto");
const yt = require("./_lib/youtube");
const { getDriveAccessToken } = require("./_lib/google-drive");
const { json, configOk, requireUser, supabaseRest, hashState, encryptRefreshToken, getYoutubeAccessToken, redirect, CLIENT_ID, CLIENT_SECRET, REDIRECT_URI, SCOPES } = yt;

const APP_BASE_URL = (process.env.APP_BASE_URL || "https://kretek.vercel.app").replace(/\/$/, "");

async function callback(req, res) {
  let stage = "callback_start";
  if (req.query.error) {
    console.error("YouTube OAuth callback rejected by Google:", String(req.query.error));
    return redirect(res, "error", req.query.error);
  }
  const code = typeof req.query.code === "string" ? req.query.code : "";
  const state = typeof req.query.state === "string" ? req.query.state : "";
  if (!code || !state) return redirect(res, "error", "missing_code_or_state");
  try {
    stage = "state_lookup";
    const stateHash = hashState(state);
    const rows = await supabaseRest("youtube_oauth_states?select=user_id,expires_at&state_hash=eq." + encodeURIComponent(stateHash));
    const stateRow = rows?.[0];
    await supabaseRest("youtube_oauth_states?state_hash=eq." + encodeURIComponent(stateHash), { method: "DELETE" });
    if (!stateRow || new Date(stateRow.expires_at).getTime() < Date.now()) {
      console.error("YouTube OAuth callback failed at state validation:", stateRow ? "expired" : "not_found");
      return redirect(res, "error", "state_invalid_or_expired");
    }
    stage = "google_token_exchange";
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code, client_id: CLIENT_ID, client_secret: CLIENT_SECRET, redirect_uri: REDIRECT_URI, grant_type: "authorization_code" })
    });
    const tokens = await tokenResponse.json();
    if (!tokenResponse.ok || !tokens.access_token) {
      const reason = tokens.error_description || tokens.error || "google_token_exchange_failed";
      console.error("YouTube OAuth Google token exchange failed:", tokenResponse.status, reason);
      return redirect(res, "error", reason);
    }
    if (!tokens.refresh_token) {
      console.error("YouTube OAuth callback failed: Google did not return a refresh token.");
      return redirect(res, "error", "refresh_token_missing_revoke_old_consent_and_retry");
    }
    stage = "youtube_channel_lookup";
    const [channelResponse, profileResponse] = await Promise.all([
      fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", { headers: { Authorization: "Bearer " + tokens.access_token } }),
      fetch("https://www.googleapis.com/oauth2/v2/userinfo", { headers: { Authorization: "Bearer " + tokens.access_token } })
    ]);
    const channelData = await channelResponse.json();
    const profile = await profileResponse.json().catch(() => ({}));
    const channel = channelData.items?.[0];
    if (!channel?.id) {
      const reason = channelData.error?.message || "youtube_channel_not_found";
      console.error("YouTube OAuth channel lookup failed:", channelResponse.status, reason);
      return redirect(res, "error", reason);
    }
    stage = "save_connection";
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
    console.info("YouTube OAuth connection saved successfully for channel:", channel.id);
    return redirect(res, "connected");
  } catch (error) {
    console.error("YouTube OAuth callback failed at stage=" + stage, error?.message || error);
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
  const activeSessions = await supabaseRest("youtube_upload_sessions?select=id,file_size,title,scheduled_at&user_id=eq." + encodeURIComponent(user.id) + "&job_id=eq." + encodeURIComponent(jobId) + "&status=eq.uploading&order=created_at.desc&limit=1");
  if (activeSessions?.[0]) {
    const active = activeSessions[0];
    return json(res, 200, { sessionId: active.id, fileSize: active.file_size, title: active.title, scheduledAt: active.scheduled_at, alreadyRunning: true });
  }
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

async function uploadStatus(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "Method tidak diizinkan." });
  const user = await requireUser(req);
  const body = typeof req.body === "object" && req.body ? req.body : {};
  const sessionId = String(body.sessionId || "");
  if (!sessionId) return json(res, 400, { error: "Sesi upload tidak ditemukan." });
  const rows = await supabaseRest("youtube_upload_sessions?select=id,status,next_offset,file_size,youtube_video_id,last_error,thumbnail_uploaded,scheduled_at&user_id=eq." + encodeURIComponent(user.id) + "&id=eq." + encodeURIComponent(sessionId));
  const session = rows?.[0];
  if (!session) return json(res, 404, { error: "Sesi upload tidak ditemukan." });
  const size = Number(session.file_size || 0);
  const offset = Number(session.next_offset || 0);
  const completed = session.status === "completed";
  const failed = session.status === "failed";
  return json(res, 200, {
    status: session.status,
    completed,
    failed,
    progress: completed ? 100 : (size > 0 ? Math.max(0, Math.min(99, Math.floor(offset / size * 100))) : 0),
    uploadedBytes: offset,
    totalBytes: size,
    videoId: session.youtube_video_id || null,
    youtubeUrl: session.youtube_video_id ? "https://www.youtube.com/watch?v=" + session.youtube_video_id : null,
    scheduledAt: session.scheduled_at || null,
    thumbnailUploaded: Boolean(session.thumbnail_uploaded),
    lastError: session.last_error || null
  });
}


async function railwayUsage(req, res) {
  if (req.method !== "GET") return json(res, 405, { error: "Metode tidak diizinkan." });
  await requireUser(req);
  if (!process.env.RAILWAY_API_TOKEN) {
    return json(res, 503, { configured: false, error: "Koneksi Railway belum dikonfigurasi. Tambahkan RAILWAY_API_TOKEN sebagai Secret di Vercel." });
  }
  const query = `query EstimatedUsageForWorkspace(
    $measurements: [MetricMeasurement!]!,
    $workspaceId: String!,
    $includeDeleted: Boolean
  ) {
    estimatedUsage(
      measurements: $measurements,
      workspaceId: $workspaceId,
      includeDeleted: $includeDeleted
    ) {
      measurement
      estimatedValue
      projectId
    }
  }`;
  const response = await fetch("https://backboard.railway.com/graphql/v2", {
    method: "POST",
    headers: { Authorization: "Bearer " + process.env.RAILWAY_API_TOKEN, "Content-Type": "application/json" },
    body: JSON.stringify({
      query,
      variables: {
        workspaceId: "de236200-7dba-4b2a-a00a-23b1f3c5c18f",
        includeDeleted: false,
        measurements: ["CPU_USAGE", "MEMORY_USAGE_GB", "NETWORK_RX_GB", "NETWORK_TX_GB", "DISK_USAGE_GB"]
      }
    })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.errors?.length) {
    console.error("Railway GraphQL error:", result.errors?.[0]?.message || response.status);
    return json(res, 502, { error: "Railway menolak permintaan data. Periksa token dan izin workspace." });
  }
  const rows = Array.isArray(result.data?.estimatedUsage) ? result.data.estimatedUsage : [];
  const projectRows = rows.filter(row => row.projectId === "35321563-6d78-4ac5-95ca-f8725c3b67e9");
  let billing = {};
  try {
    const billingQuery = `query WorkspaceBilling($workspaceId: String!) {
      workspace(workspaceId: $workspaceId) { id name customer { __typename } }
    }`;
    const billingResult = await fetch("https://backboard.railway.com/graphql/v2", {
      method: "POST",
      headers: { Authorization: "Bearer " + process.env.RAILWAY_API_TOKEN, "Content-Type": "application/json" },
      body: JSON.stringify({ query: billingQuery, variables: { workspaceId: "de236200-7dba-4b2a-a00a-23b1f3c5c18f" } })
    }).then(response => response.json());
    const customerType = billingResult.data?.workspace?.customer?.__typename;
    if (customerType) {
      const typeResult = await fetch("https://backboard.railway.com/graphql/v2", {
        method: "POST",
        headers: { Authorization: "Bearer " + process.env.RAILWAY_API_TOKEN, "Content-Type": "application/json" },
        body: JSON.stringify({ query: 'query CustomerFields($name: String!) { __type(name: $name) { fields { name type { kind name ofType { kind name ofType { kind name } } } } } }', variables: { name: customerType } })
      }).then(response => response.json());
      const candidates = ["creditBalance", "currentUsage", "remainingUsageCreditBalance", "appliedCredits"];
      const namedKind = type => { let current = type; while (current && (current.kind === "NON_NULL" || current.kind === "LIST")) current = current.ofType; return current?.kind || null; };
      const fields = (typeResult.data?.__type?.fields || []).filter(field => candidates.includes(field.name) && ["SCALAR", "ENUM"].includes(namedKind(field.type)));
      if (fields.length) {
        const selection = fields.map(field => field.name).join(" ");
        const customerData = await fetch("https://backboard.railway.com/graphql/v2", {
          method: "POST",
          headers: { Authorization: "Bearer " + process.env.RAILWAY_API_TOKEN, "Content-Type": "application/json" },
          body: JSON.stringify({ query: `query WorkspaceBillingValues($workspaceId: String!) { workspace(workspaceId: $workspaceId) { customer { ${selection} } } }`, variables: { workspaceId: "de236200-7dba-4b2a-a00a-23b1f3c5c18f" } })
        }).then(response => response.json());
        billing = customerData.data?.workspace?.customer || {};
      }
    }
  } catch (billingError) {
    console.warn("Railway billing details unavailable:", billingError.message);
  }
  const pick = name => {
    const row = projectRows.find(item => item.measurement === name);
    return row && Number.isFinite(Number(row.estimatedValue)) ? Number(row.estimatedValue) : null;
  };
  return json(res, 200, {
    configured: true,
    creditBalance: billing.creditBalance != null && Number.isFinite(Number(billing.creditBalance)) ? Number(billing.creditBalance) : null,
    currentBill: billing.currentUsage != null && Number.isFinite(Number(billing.currentUsage)) ? Number(billing.currentUsage) : null,
    workerCost: null,
    cpu: pick("CPU_USAGE"),
    memory: pick("MEMORY_USAGE_GB"),
    networkIn: pick("NETWORK_RX_GB"),
    networkOut: pick("NETWORK_TX_GB"),
    disk: pick("DISK_USAGE_GB"),
    creditNote: billing.creditBalance != null ? "Saldo kredit Railway." : "Saldo kredit tidak tersedia dari API ini.",
    billNote: billing.currentUsage != null ? "Pemakaian biaya saat ini menurut Railway." : "Tagihan berjalan belum tersedia dari API ini.",
    workerCostNote: "Biaya khusus worker tidak disediakan sebagai angka terpisah oleh endpoint estimasi ini.",
    resourceNote: "CPU dalam core dan RAM dalam GB (estimasi Railway).",
    message: "Data resource Railway berhasil dimuat.",
    updatedAt: new Date().toISOString()
  });
}

module.exports = async function handler(req, res) {
  const action = typeof req.query.action === "string" ? req.query.action : "";
  if (action === "railway-usage") {
    try { return await railwayUsage(req, res); }
    catch (error) { console.error("Railway usage API error:", error.message); return json(res, error.statusCode || 500, { error: error.statusCode === 401 ? error.message : "Data Railway gagal dimuat." }); }
  }
  if (!configOk()) {
    if (action === "callback") return redirect(res, "error", "youtube_configuration_missing");
    return json(res, 503, { error: "Konfigurasi koneksi YouTube belum lengkap." });
  }
  try {
    if (req.method === "GET" && (req.query.code || req.query.error)) {
      if (typeof req.query.state === "string" && req.query.state.includes(".")) {
        return require("./google-drive/callback")(req, res);
      }
      return callback(req, res);
    }
    if (action === "status") return await status(req, res);
    if (action === "start") return await start(req, res);
    if (action === "disconnect") return await disconnect(req, res);
    if (action === "upload-start") return await uploadStart(req, res);
    if (action === "upload-status") return await uploadStatus(req, res);
    return json(res, 404, { error: "Aksi YouTube tidak dikenal." });
  } catch (error) {
    console.error("YouTube API error (" + action + ")", error);
    return json(res, error.statusCode || 500, { error: error.message || "Permintaan YouTube gagal." });
  }
};
