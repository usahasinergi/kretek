const { json, configOk, requireUser, supabaseRest, getYoutubeAccessToken } = require("../_lib/youtube");
const { getDriveAccessToken } = require("../_lib/google-drive");

const CHUNK_SIZE = 8 * 1024 * 1024;

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "Method tidak diizinkan." });
  if (!configOk()) return json(res, 503, { error: "Konfigurasi koneksi YouTube belum lengkap." });
  try {
    const user = await requireUser(req);
    const body = typeof req.body === "object" && req.body ? req.body : {};
    const sessionId = String(body.sessionId || "");
    if (!sessionId) return json(res, 400, { error: "Sesi upload tidak ditemukan." });
    const rows = await supabaseRest("youtube_upload_sessions?select=*&id=eq." + encodeURIComponent(sessionId) + "&user_id=eq." + encodeURIComponent(user.id));
    const session = rows?.[0];
    if (!session) return json(res, 404, { error: "Sesi upload tidak ditemukan." });
    if (session.status === "completed") return json(res, 200, { completed: true, videoId: session.youtube_video_id, progress: 100 });
    const start = Number(session.next_offset);
    const size = Number(session.file_size);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(size) || start < 0 || start >= size) return json(res, 409, { error: "Posisi upload tidak valid." });
    const end = Math.min(start + CHUNK_SIZE, size) - 1;
    const [{ accessToken: youtubeToken }, { accessToken: driveToken }] = await Promise.all([
      getYoutubeAccessToken(user.id),
      getDriveAccessToken(user.id)
    ]);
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
      headers: {
        "Content-Type": "video/mp4",
        "Content-Length": String(chunk.length),
        "Content-Range": "bytes " + start + "-" + end + "/" + size,
        Authorization: "Bearer " + youtubeToken
      },
      body: chunk
    });
    if (uploadResponse.status === 308) {
      const nextOffset = end + 1;
      await supabaseRest("youtube_upload_sessions?id=eq." + encodeURIComponent(session.id) + "&user_id=eq." + encodeURIComponent(user.id), {
        method: "PATCH", headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ next_offset: nextOffset, updated_at: new Date().toISOString() })
      });
      return json(res, 200, { completed: false, progress: Math.floor(nextOffset / size * 100), uploadedBytes: nextOffset, totalBytes: size });
    }
    const result = await uploadResponse.json().catch(() => ({}));
    if (!uploadResponse.ok) throw new Error(result.error?.message || "YouTube gagal menerima potongan video (HTTP " + uploadResponse.status + ").");
    const videoId = result.id;
    if (!videoId) throw new Error("YouTube tidak mengembalikan ID video setelah upload.");
    const youtubeUrl = "https://www.youtube.com/watch?v=" + videoId;
    await supabaseRest("youtube_upload_sessions?id=eq." + encodeURIComponent(session.id) + "&user_id=eq." + encodeURIComponent(user.id), {
      method: "PATCH", headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ next_offset: size, status: "completed", youtube_video_id: videoId, updated_at: new Date().toISOString() })
    });
    await supabaseRest("youtube_publications?on_conflict=user_id,job_id", {
      method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ user_id: user.id, job_id: session.job_id, youtube_video_id: videoId, title: session.title, privacy_status: session.privacy_status, youtube_url: youtubeUrl })
    });
    return json(res, 200, { completed: true, progress: 100, videoId, youtubeUrl });
  } catch (error) {
    console.error("YouTube upload chunk failed", error);
    return json(res, error.statusCode || 500, { error: error.message || "Upload YouTube gagal." });
  }
};
