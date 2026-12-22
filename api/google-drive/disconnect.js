const { json, configOk, requireUser, supabaseRest } = require("../_lib/google-drive");

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "Method tidak diizinkan." });
  if (!configOk()) return json(res, 503, { error: "Konfigurasi Google Drive belum lengkap." });
  try {
    const user = await requireUser(req);
    await supabaseRest("google_drive_connections?user_id=eq." + encodeURIComponent(user.id), { method: "DELETE", headers: { Prefer: "return=minimal" } });
    return json(res, 200, { ok: true });
  } catch (error) {
    return json(res, error.statusCode || 500, { error: error.message || "Tidak dapat memutus koneksi Google Drive." });
  }
};
