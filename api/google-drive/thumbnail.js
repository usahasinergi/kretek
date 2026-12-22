const { json, configOk, requireUser, getDriveAccessToken } = require("../_lib/google-drive");

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return json(res, 405, { error: "Method tidak diizinkan." });
  if (!configOk()) return json(res, 503, { error: "Konfigurasi Google Drive belum lengkap." });
  try {
    const user = await requireUser(req);
    const fileId = typeof req.query.id === "string" ? req.query.id : "";
    if (!/^[A-Za-z0-9_-]{10,200}$/.test(fileId)) return json(res, 400, { error: "ID thumbnail tidak valid." });
    const { accessToken } = await getDriveAccessToken(user.id);
    const upstream = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId) + "?alt=media", {
      headers: { Authorization: "Bearer " + accessToken }
    });
    if (!upstream.ok) {
      const detail = (await upstream.text()).slice(0, 300);
      return json(res, upstream.status === 404 ? 404 : 502, { error: "Google Drive gagal mengambil thumbnail (" + upstream.status + "): " + detail });
    }
    const contentType = upstream.headers.get("content-type") || "application/octet-stream";
    if (!contentType.startsWith("image/")) return json(res, 415, { error: "File yang tersimpan bukan gambar thumbnail." });
    const bytes = Buffer.from(await upstream.arrayBuffer());
    res.statusCode = 200;
    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Length", String(bytes.length));
    res.setHeader("Cache-Control", "private, max-age=300");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.end(bytes);
  } catch (error) {
    return json(res, error.statusCode || 500, { error: error.message || "Tidak dapat mengambil thumbnail Google Drive." });
  }
};
