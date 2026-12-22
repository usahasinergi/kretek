const { json, configOk, requireUser, getDriveAccessToken, ensureDriveFolders } = require("../_lib/google-drive");
const FOLDER_COLUMNS = { audio: "Audio", thumbnail: "Thumbnail", background: "Video Latar", output: "Video Jadi" };
module.exports = async function handler(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "Method tidak diizinkan." });
  if (!configOk()) return json(res, 503, { error: "Konfigurasi Google Drive belum lengkap." });
  try {
    const user = await requireUser(req);
    const { name, mimeType, folderKey } = req.body || {};
    if (!name || typeof name !== "string" || name.length > 240) return json(res, 400, { error: "Nama file tidak valid." });
    if (!Object.prototype.hasOwnProperty.call(FOLDER_COLUMNS, folderKey)) return json(res, 400, { error: "Jenis folder tidak valid." });
    const folders = await ensureDriveFolders(user.id);
    const folderId = folders[FOLDER_COLUMNS[folderKey]];
    const { accessToken } = await getDriveAccessToken(user.id);
    const metadata = { name: name.replace(/[\\/]/g, "_"), parents: [folderId] };
    const response = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,webViewLink", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + accessToken,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": mimeType || "application/octet-stream"
      },
      body: JSON.stringify(metadata)
    });
    if (!response.ok) {
      const body = await response.text();
      throw new Error("Google Drive gagal menyiapkan upload (" + response.status + "): " + body.slice(0, 400));
    }
    const uploadUrl = response.headers.get("location");
    if (!uploadUrl) throw new Error("Google Drive tidak mengembalikan alamat upload.");
    return json(res, 200, { uploadUrl });
  } catch (error) {
    return json(res, error.statusCode || 500, { error: error.message || "Tidak dapat menyiapkan upload." });
  }
};
