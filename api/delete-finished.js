const {
  json, configOk, requireUser, supabaseRest, getDriveAccessToken
} = require("./_lib/google-drive");

const BUCKET = "kretek-media";
const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY || "";

function parseAudioPaths(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  if (typeof value !== "string") return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return [value];
  }
}
function pathsFromJob(job) {
  return [
    ...parseAudioPaths(job.audio_path),
    job.thumbnail_path,
    job.background_path,
    job.output_path
  ].filter(value => typeof value === "string" && value.length > 0);
}
function driveId(path) {
  return path.startsWith("gdrive:") ? path.slice(7) : "";
}
function storagePath(path) {
  return path && !path.startsWith("gdrive:") ? path : "";
}

async function deleteDriveFile(accessToken, fileId) {
  const response = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId), {
    method: "DELETE",
    headers: { Authorization: "Bearer " + accessToken }
  });
  if (response.status === 404 || response.status === 410) return;
  if (!response.ok) {
    const detail = await response.text();
    throw new Error("Google Drive gagal menghapus file " + fileId + " (" + response.status + "): " + detail.slice(0, 250));
  }
}
async function deleteStorageFiles(paths) {
  if (!paths.length) return;
  const response = await fetch(SUPABASE_URL + "/storage/v1/object/" + BUCKET, {
    method: "DELETE",
    headers: {
      apikey: SUPABASE_SECRET_KEY,
      Authorization: "Bearer " + SUPABASE_SECRET_KEY,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ prefixes: paths })
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error("Storage Kretek gagal menghapus file (" + response.status + "): " + detail.slice(0, 300));
  }
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "Method tidak diizinkan." });
  if (!configOk()) return json(res, 503, { error: "Konfigurasi Google Drive belum lengkap." });
  try {
    const user = await requireUser(req);
    const body = typeof req.body === "object" && req.body ? req.body : {};
    const jobId = String(body.jobId || "");
    if (!jobId) return json(res, 400, { error: "Video yang akan dihapus belum dipilih." });

    const jobs = await supabaseRest("render_jobs?select=id,status,audio_path,thumbnail_path,background_path,output_path&user_id=eq." + encodeURIComponent(user.id) + "&id=eq." + encodeURIComponent(jobId));
    const job = jobs?.[0];
    if (!job || job.status !== "completed") return json(res, 404, { error: "Video jadi tidak ditemukan atau statusnya bukan Selesai." });

    const instruments = await supabaseRest("youtube_instruments?select=id,thumbnail_path&user_id=eq." + encodeURIComponent(user.id) + "&job_id=eq." + encodeURIComponent(jobId));
    const targetPaths = [...pathsFromJob(job), ...(instruments || []).map(item => item.thumbnail_path).filter(Boolean)];

    // Hindari menghapus file yang masih dipakai oleh proyek lain milik pengguna yang sama.
    const otherJobs = await supabaseRest("render_jobs?select=id,audio_path,thumbnail_path,background_path,output_path&user_id=eq." + encodeURIComponent(user.id) + "&id=neq." + encodeURIComponent(jobId));
    const otherInstruments = await supabaseRest("youtube_instruments?select=thumbnail_path&user_id=eq." + encodeURIComponent(user.id) + "&job_id=neq." + encodeURIComponent(jobId));
    const protectedPaths = new Set([
      ...(otherJobs || []).flatMap(pathsFromJob),
      ...(otherInstruments || []).map(item => item.thumbnail_path).filter(Boolean)
    ]);
    const deletablePaths = [...new Set(targetPaths)].filter(path => !protectedPaths.has(path));
    const driveIds = [...new Set(deletablePaths.map(driveId).filter(Boolean))];
    const storagePaths = [...new Set(deletablePaths.map(storagePath).filter(Boolean))];

    if (driveIds.length) {
      const { accessToken } = await getDriveAccessToken(user.id);
      for (const fileId of driveIds) await deleteDriveFile(accessToken, fileId);
    }
    await deleteStorageFiles(storagePaths);

    // Hapus relasi terlebih dahulu; data YouTube di platform YouTube tetap dibiarkan.
    await supabaseRest("youtube_upload_sessions?job_id=eq." + encodeURIComponent(jobId) + "&user_id=eq." + encodeURIComponent(user.id), {
      method: "DELETE", headers: { Prefer: "return=minimal" }
    });
    await supabaseRest("youtube_instruments?job_id=eq." + encodeURIComponent(jobId) + "&user_id=eq." + encodeURIComponent(user.id), {
      method: "DELETE", headers: { Prefer: "return=minimal" }
    });
    await supabaseRest("youtube_publications?job_id=eq." + encodeURIComponent(jobId) + "&user_id=eq." + encodeURIComponent(user.id), {
      method: "DELETE", headers: { Prefer: "return=minimal" }
    });
    await supabaseRest("render_jobs?id=eq." + encodeURIComponent(jobId) + "&user_id=eq." + encodeURIComponent(user.id), {
      method: "DELETE",
      headers: { Prefer: "return=minimal" }
    });

    return json(res, 200, {
      deleted: true,
      deletedDriveFiles: driveIds.length,
      deletedStorageFiles: storagePaths.length,
      youtubeVideoPreserved: true
    });
  } catch (error) {
    console.error("Delete finished video failed", error);
    return json(res, error.statusCode || 500, { error: error.message || "Penghapusan video gagal." });
  }
};
