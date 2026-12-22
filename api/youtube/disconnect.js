const { json, configOk, requireUser, supabaseRest } = require("../_lib/youtube");

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "Method tidak diizinkan." });
  if (!configOk()) return json(res, 503, { error: "Konfigurasi koneksi YouTube belum lengkap." });
  try {
    const user = await requireUser(req);
    await supabaseRest("youtube_connections?user_id=eq." + encodeURIComponent(user.id), { method: "DELETE" });
    return json(res, 200, { disconnected: true });
  } catch (error) {
    return json(res, error.statusCode || 500, { error: error.message || "Tidak dapat memutus koneksi YouTube." });
  }
};
