const crypto = require("crypto");

const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || "";
const SECRET_KEY = process.env.SUPABASE_SECRET_KEY || "";
const SERVER_SECRET = process.env.KRETEK_SERVER_SECRET || "";
const REDIRECT_URI = process.env.GOOGLE_REDIRECT_URI || "https://kretek.vercel.app/api/google-drive/callback";
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || process.env.YOUTUBE_CLIENT_ID || "";
const GOOGLE_CLIENT_SECRET = process.env.YOUTUBE_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET || "";

function json(res, status, body) {
  res.status(status).setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  return res.end(JSON.stringify(body));
}
function configOk() {
  return SUPABASE_URL && PUBLISHABLE_KEY && SECRET_KEY && SERVER_SECRET.length >= 32 &&
    GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET;
}
function keyFor(label) {
  if (!SERVER_SECRET) throw new Error("KRETEK_SERVER_SECRET belum diatur di Vercel.");
  return crypto.createHmac("sha256", SERVER_SECRET).update("kretek:" + label).digest();
}
async function requireUser(req) {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token) throw Object.assign(new Error("Sesi login tidak ditemukan. Silakan masuk kembali."), { statusCode: 401 });
  const response = await fetch(SUPABASE_URL + "/auth/v1/user", {
    headers: { apikey: PUBLISHABLE_KEY, Authorization: "Bearer " + token }
  });
  if (!response.ok) throw Object.assign(new Error("Sesi login tidak valid atau sudah berakhir."), { statusCode: 401 });
  return response.json();
}
function createState(userId) {
  const payload = Buffer.from(JSON.stringify({
    sub: userId, exp: Math.floor(Date.now() / 1000) + 10 * 60,
    nonce: crypto.randomBytes(18).toString("base64url")
  })).toString("base64url");
  const signature = crypto.createHmac("sha256", keyFor("oauth-state")).update(payload).digest("base64url");
  return payload + "." + signature;
}
function verifyState(state) {
  if (typeof state !== "string" || state.length > 2000) throw new Error("State OAuth tidak valid.");
  const parts = state.split(".");
  if (parts.length !== 2) throw new Error("State OAuth tidak valid.");
  const expected = crypto.createHmac("sha256", keyFor("oauth-state")).update(parts[0]).digest();
  const actual = Buffer.from(parts[1], "base64url");
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) throw new Error("State OAuth tidak valid.");
  const payload = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
  if (!payload.sub || !payload.exp || payload.exp < Math.floor(Date.now() / 1000)) throw new Error("Sesi penghubung kedaluwarsa. Ulangi dari Kretek.");
  return payload;
}
function encryptRefreshToken(token) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", keyFor("drive-token-encryption"), iv);
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return {
    refresh_token_ciphertext: ciphertext.toString("base64"),
    refresh_token_iv: iv.toString("base64"),
    refresh_token_tag: cipher.getAuthTag().toString("base64")
  };
}
function decryptRefreshToken(row) {
  const decipher = crypto.createDecipheriv("aes-256-gcm", keyFor("drive-token-encryption"), Buffer.from(row.refresh_token_iv, "base64"));
  decipher.setAuthTag(Buffer.from(row.refresh_token_tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(row.refresh_token_ciphertext, "base64")), decipher.final()
  ]).toString("utf8");
}
async function supabaseRest(path, options = {}) {
  const response = await fetch(SUPABASE_URL + "/rest/v1/" + path, {
    ...options, headers: { apikey: SECRET_KEY, "Content-Type": "application/json", ...(options.headers || {}) }
  });
  const body = await response.text();
  if (!response.ok) throw new Error("Penyimpanan koneksi gagal (" + response.status + "): " + body.slice(0, 300));
  return body ? JSON.parse(body) : null;
}
async function getDriveConnection(userId) {
  const rows = await supabaseRest("google_drive_connections?select=*&user_id=eq." + encodeURIComponent(userId));
  if (!rows?.[0]) throw new Error("Google Drive belum terhubung.");
  return rows[0];
}
async function getDriveAccessToken(userId) {
  const row = await getDriveConnection(userId);
  const refreshToken = decryptRefreshToken(row);
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID, client_secret: GOOGLE_CLIENT_SECRET,
      refresh_token: refreshToken, grant_type: "refresh_token"
    })
  });
  const tokens = await response.json();
  if (!response.ok || !tokens.access_token) throw new Error(tokens.error_description || tokens.error || "Tidak dapat memperbarui akses Google Drive.");
  return { accessToken: tokens.access_token, connection: row };
}
async function driveRequest(accessToken, url, options = {}) {
  const response = await fetch(url, {
    ...options, headers: { Authorization: "Bearer " + accessToken, ...(options.headers || {}) }
  });
  const body = await response.text();
  if (!response.ok) throw new Error("Google Drive API (" + response.status + "): " + body.slice(0, 500));
  return body ? JSON.parse(body) : null;
}
async function createDriveFolder(accessToken, name, parentId) {
  const metadata = { name, mimeType: "application/vnd.google-apps.folder" };
  if (parentId) metadata.parents = [parentId];
  return driveRequest(accessToken, "https://www.googleapis.com/drive/v3/files?fields=id,name", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(metadata)
  });
}
async function ensureDriveFolders(userId) {
  const { accessToken, connection } = await getDriveAccessToken(userId);
  const folderSpecs = [
    ["root_folder_id", "Kretek", null],
    ["audio_folder_id", "Audio", "root_folder_id"],
    ["thumbnail_folder_id", "Thumbnail", "root_folder_id"],
    ["background_folder_id", "Video Latar", "root_folder_id"],
    ["output_folder_id", "Video Jadi", "root_folder_id"]
  ];
  const updated = {};
  for (const [column, name, parentColumn] of folderSpecs) {
    let id = connection[column];
    if (!id) {
      const parentId = parentColumn ? (updated[parentColumn] || connection[parentColumn]) : null;
      const folder = await createDriveFolder(accessToken, name, parentId);
      id = folder.id;
      updated[column] = id;
    }
  }
  if (Object.keys(updated).length) {
    await supabaseRest("google_drive_connections?user_id=eq." + encodeURIComponent(userId), {
      method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(updated)
    });
  }
  return Object.fromEntries(folderSpecs.map(([column, name]) => [name, updated[column] || connection[column]]));
}
module.exports = {
  json, configOk, requireUser, createState, verifyState, encryptRefreshToken,
  decryptRefreshToken, supabaseRest, getDriveConnection, getDriveAccessToken,
  driveRequest, ensureDriveFolders, REDIRECT_URI
};
