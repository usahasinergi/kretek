const { json, configOk, requireUser, createState, REDIRECT_URI } = require("../_lib/google-drive");

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "Method tidak diizinkan." });
  if (!configOk()) return json(res, 503, { error: "Konfigurasi Google Drive belum lengkap. Periksa Environment Variables Vercel." });
  try {
    const user = await requireUser(req);
    const state = createState(user.id);
    const params = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID,
      redirect_uri: REDIRECT_URI,
      response_type: "code",
      scope: "openid email https://www.googleapis.com/auth/drive.file",
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: "true",
      state
    });
    return json(res, 200, { authUrl: "https://accounts.google.com/o/oauth2/v2/auth?" + params.toString() });
  } catch (error) {
    return json(res, error.statusCode || 500, { error: error.message || "Tidak dapat memulai koneksi Google Drive." });
  }
};
