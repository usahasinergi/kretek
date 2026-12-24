const {
  json, configOk, verifyState, encryptRefreshToken, supabaseRest, REDIRECT_URI
} = require("../_lib/google-drive");

function page(res, status, title, message) {
  res.status(status).setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  return res.end(`<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Kretek · Google Drive</title><body style="margin:0;background:#10131c;color:#f2eee7;font:16px Arial,sans-serif;display:grid;min-height:100vh;place-items:center"><main style="max-width:480px;padding:36px;background:#1a202d;border:1px solid #343b49;border-radius:16px"><h2>${title}</h2><p style="color:#b5bfce;line-height:1.6">${message}</p><a href="https://kretek.vercel.app/" style="color:#e6bd8b">Kembali ke Kretek</a></main></body></html>`);
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return page(res, 405, "Metode tidak diizinkan", "Silakan mulai koneksi dari menu Pengaturan di Kretek.");
  if (req.query.error) return page(res, 400, "Google membatalkan koneksi", "Izin Google Drive tidak diberikan. Kembali ke Kretek dan coba lagi.");
  if (!configOk()) return page(res, 503, "Konfigurasi belum lengkap", "Environment Variables Vercel belum lengkap.");
  try {
    const code = req.query.code;
    const state = verifyState(req.query.state);
    if (!code) throw new Error("Kode otorisasi Google tidak ditemukan.");

    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID || process.env.YOUTUBE_CLIENT_ID,
        client_secret: process.env.YOUTUBE_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: REDIRECT_URI,
        grant_type: "authorization_code"
      })
    });
    const tokens = await tokenResponse.json();
    if (!tokenResponse.ok) throw new Error(tokens.error_description || tokens.error || "Google gagal memverifikasi kode.");
    if (!tokens.refresh_token) throw new Error("Google tidak mengirim refresh token. Hapus izin Kretek dari akun Google lalu hubungkan ulang.");

    const userResponse = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
      headers: { Authorization: "Bearer " + tokens.access_token }
    });
    const googleUser = await userResponse.json();
    if (!userResponse.ok || !googleUser.email) throw new Error("Email akun Google tidak berhasil dibaca.");

    const encrypted = encryptRefreshToken(tokens.refresh_token);
    await supabaseRest("google_drive_connections?on_conflict=user_id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({
        user_id: state.sub,
        google_email: googleUser.email,
        ...encrypted,
        updated_at: new Date().toISOString()
      })
    });
    return page(res, 200, "Google Drive berhasil terhubung", "Akun " + String(googleUser.email).replace(/[&<>"]/g, "") + " sudah terhubung dengan Kretek. Anda dapat kembali ke aplikasi.");
  } catch (error) {
    return page(res, 400, "Koneksi Google Drive belum berhasil", String(error.message || "Terjadi kesalahan.").replace(/[&<>"]/g, ""));
  }
};
