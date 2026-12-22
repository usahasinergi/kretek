const crypto = require("crypto");
const { json, configOk, requireUser, supabaseRest, hashState, CLIENT_ID, REDIRECT_URI, SCOPES } = require("../_lib/youtube");

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "Method tidak diizinkan." });
  if (!configOk()) return json(res, 503, { error: "Konfigurasi koneksi YouTube belum lengkap. Periksa kredensial OAuth YouTube di Vercel." });
  try {
    const user = await requireUser(req);
    const state = crypto.randomBytes(36).toString("base64url");
    await supabaseRest("youtube_oauth_states", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ state_hash: hashState(state), user_id: user.id, expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString() })
    });
    const params = new URLSearchParams({
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT_URI,
      response_type: "code",
      scope: SCOPES.join(" "),
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: "true",
      state
    });
    return json(res, 200, { authUrl: "https://accounts.google.com/o/oauth2/v2/auth?" + params.toString() });
  } catch (error) {
    return json(res, error.statusCode || 500, { error: error.message || "Tidak dapat memulai koneksi YouTube." });
  }
};
