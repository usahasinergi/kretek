const crypto = require("crypto");

const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || "";
const SECRET_KEY = process.env.SUPABASE_SECRET_KEY || "";
const SERVER_SECRET = process.env.KRETEK_SERVER_SECRET || "";
const REDIRECT_URI = process.env.GOOGLE_REDIRECT_URI || "https://kretek.vercel.app/api/google-drive/callback";

function json(res, status, body) {
  res.status(status).setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  return res.end(JSON.stringify(body));
}

function configOk() {
  return SUPABASE_URL && PUBLISHABLE_KEY && SECRET_KEY && SERVER_SECRET &&
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET;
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
    sub: userId,
    exp: Math.floor(Date.now() / 1000) + 10 * 60,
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

async function supabaseRest(path, options = {}) {
  const response = await fetch(SUPABASE_URL + "/rest/v1/" + path, {
    ...options,
    headers: {
      apikey: SECRET_KEY,
      Authorization: "Bearer " + SECRET_KEY,
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
  const body = await response.text();
  if (!response.ok) throw new Error("Penyimpanan koneksi gagal (" + response.status + "): " + body.slice(0, 300));
  return body ? JSON.parse(body) : null;
}

module.exports = {
  json, configOk, requireUser, createState, verifyState,
  encryptRefreshToken, supabaseRest, REDIRECT_URI
};
