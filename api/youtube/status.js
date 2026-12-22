const { json, configOk, requireUser, supabaseRest } = require("../_lib/youtube");

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return json(res, 405, { error: "Method tidak diizinkan." });
  if (!configOk()) return json(res, 503, { error: "Konfigurasi koneksi YouTube belum lengkap." });
  try {
    const user = await requireUser(req);
    const rows = await supabaseRest("youtube_connections?select=google_email,channel_id,channel_title,channel_handle,connected_at&user_id=eq." + encodeURIComponent(user.id));
    const row = rows && rows[0];
    return json(res, 200, { connected: !!row, email: row?.google_email || null, channelId: row?.channel_id || null, channelTitle: row?.channel_title || null, channelHandle: row?.channel_handle || null, connectedAt: row?.connected_at || null });
  } catch (error) {
    return json(res, error.statusCode || 500, { error: error.message || "Tidak dapat membaca status YouTube." });
  }
};
