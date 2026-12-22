const { json, configOk, requireUser, supabaseRest } = require("../_lib/google-drive");

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return json(res, 405, { error: "Method tidak diizinkan." });
  if (!configOk()) return json(res, 503, { error: "Konfigurasi Google Drive belum lengkap." });
  try {
    const user = await requireUser(req);
    const rows = await supabaseRest("google_drive_connections?select=google_email,created_at,updated_at&user_id=eq." + encodeURIComponent(user.id));
    const row = rows && rows[0];
    return json(res, 200, { connected: !!row, email: row ? row.google_email : null, connectedAt: row ? row.created_at : null });
  } catch (error) {
    return json(res, error.statusCode || 500, { error: error.message || "Tidak dapat membaca status Google Drive." });
  }
};
