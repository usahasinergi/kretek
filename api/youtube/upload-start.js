const { json, configOk, requireUser, supabaseRest, getYoutubeAccessToken } = require("../_lib/youtube");
const { getDriveAccessToken } = require("../_lib/google-drive");

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "Method tidak diizinkan." });
  if (!configOk()) return json(res, 503, { error: "Konfigurasi koneksi YouTube belum lengkap." });
  try {
    const user = await requireUser(req);
    const body = typeof req.body === "object" && req.body ? req.body : {};
    const jobId = String(body.jobId || "");
    const title = String(body.title || "").trim().slice(0, 100);
    const description = String(body.description || "").trim().slice(0, 5000);
    const privacyStatus = ["private","unlisted","public"].includes(body.privacyStatus) ? body.privacyStatus : "private";
    if (!jobId || !title) return json(res, 400, { error: "Pilih video dan isi judul YouTube." });
    const jobs = await supabaseRest("render_jobs?select=id,title,status,output_path&user_id=eq." + encodeURIComponent(user.id) + "&id=eq." + encodeURIComponent(jobId));
    const job = jobs?.[0];
    if (!job || job.status !== "completed" || !job.output_path?.startsWith("gdrive:")) return json(res, 404, { error: "Video jadi tidak ditemukan atau file belum tersimpan di Google Drive." });

    const [{ accessToken: youtubeToken }, { accessToken: driveToken }] = await Promise.all([
      getYoutubeAccessToken(user.id),
      getDriveAccessToken(user.id)
    ]);
    const driveFileId = job.output_path.slice(7);
    const metadataResponse = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(driveFileId) + "?fields=id,name,size,mimeType", {
      headers: { Authorization: "Bearer " + driveToken }
    });
    const metadata = await metadataResponse.json();
    if (!metadataResponse.ok) throw new Error(metadata.error?.message || "Tidak dapat membaca file video di Google Drive.");
    const fileSize = Number(metadata.size);
    if (!Number.isSafeInteger(fileSize) || fileSize <= 0) throw new Error("Ukuran file video tidak valid.");

    const initResponse = await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + youtubeToken,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Length": String(fileSize),
        "X-Upload-Content-Type": metadata.mimeType || "video/mp4"
      },
      body: JSON.stringify({
        snippet: { title, description, categoryId: "10" },
        status: { privacyStatus, selfDeclaredMadeForKids: false }
      })
    });
    if (!initResponse.ok) {
      const detail = await initResponse.text();
      throw new Error("YouTube tidak dapat menyiapkan upload (" + initResponse.status + "): " + detail.slice(0, 400));
    }
    const uploadUrl = initResponse.headers.get("location");
    if (!uploadUrl) throw new Error("YouTube tidak mengembalikan alamat upload.");
    const sessions = await supabaseRest("youtube_upload_sessions", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        user_id: user.id, job_id: job.id, drive_file_id: driveFileId, upload_url: uploadUrl,
        file_size: fileSize, next_offset: 0, title, description, privacy_status: privacyStatus, status: "uploading"
      })
    });
    const session = sessions?.[0];
    if (!session?.id) throw new Error("Sesi upload tidak berhasil disimpan.");
    return json(res, 200, { sessionId: session.id, fileSize, title, channelTitle: "YouTube" });
  } catch (error) {
    console.error("YouTube upload start failed", error);
    return json(res, error.statusCode || 500, { error: error.message || "Tidak dapat memulai upload YouTube." });
  }
};
