const { json, configOk, requireUser } = require("../_lib/google-drive");

module.exports.config = { api: { bodyParser: false } };

async function handler(req, res) {
  if (req.method !== "PUT") return json(res, 405, { error: "Method tidak diizinkan." });
  if (!configOk()) return json(res, 503, { error: "Konfigurasi Google Drive belum lengkap." });
  try {
    await requireUser(req);
    const uploadUrl = req.headers["x-drive-upload-url"];
    const range = req.headers["content-range"] || "";
    const mimeType = req.headers["x-file-mime"] || "application/octet-stream";
    if (typeof uploadUrl !== "string") return json(res, 400, { error: "Sesi upload tidak ditemukan." });
    const parsed = new URL(uploadUrl);
    if (parsed.protocol !== "https:" || !["www.googleapis.com", "upload.googleapis.com"].includes(parsed.hostname) || !parsed.pathname.startsWith("/upload/drive/v3/files")) {
      return json(res, 400, { error: "Alamat upload Google Drive tidak valid." });
    }
    const match = /^bytes (\\d+)-(\\d+)\\/(\\d+)$/.exec(range);
    if (!match) return json(res, 400, { error: "Rentang data upload tidak valid." });
    const start = Number(match[1]), end = Number(match[2]), total = Number(match[3]);
    if (end < start || total <= end || end - start + 1 > 4 * 1024 * 1024) return json(res, 400, { error: "Ukuran bagian upload tidak valid." });
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 4 * 1024 * 1024) return json(res, 413, { error: "Bagian upload melebihi batas 4 MB." });
      chunks.push(chunk);
    }
    const data = Buffer.concat(chunks);
    if (data.length !== end - start + 1) return json(res, 400, { error: "Ukuran data tidak sesuai dengan rentang upload." });
    const response = await fetch(uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": mimeType, "Content-Length": String(data.length), "Content-Range": range },
      body: data,
      redirect: "manual"
    });
    if (response.status === 308) return json(res, 200, { complete: false, received: response.headers.get("range") || null });
    const body = await response.text();
    if (response.status !== 200 && response.status !== 201) {
      return json(res, 502, { error: "Google Drive gagal menerima bagian file (HTTP " + response.status + "): " + body.slice(0, 300) });
    }
    let file;
    try { file = JSON.parse(body); } catch { throw new Error("Respons akhir Google Drive tidak valid."); }
    if (!file.id) throw new Error("Google Drive tidak mengembalikan ID file.");
    return json(res, 200, { complete: true, file: { id: file.id, name: file.name } });
  } catch (error) {
    return json(res, error.statusCode || 500, { error: error.message || "Upload melalui server gagal." });
  }
};

module.exports = handler;
module.exports.config = { api: { bodyParser: false } };
