const { json, configOk, requireUser, ensureDriveFolders } = require("../_lib/google-drive");
module.exports = async function handler(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "Method tidak diizinkan." });
  if (!configOk()) return json(res, 503, { error: "Konfigurasi Google Drive belum lengkap." });
  try {
    const user = await requireUser(req);
    const folders = await ensureDriveFolders(user.id);
    return json(res, 200, { ok: true, folders });
  } catch (error) {
    return json(res, error.statusCode || 500, { error: error.message || "Tidak dapat menyiapkan folder Google Drive." });
  }
};
