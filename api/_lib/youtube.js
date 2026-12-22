const crypto = require("crypto");

const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || "";
const SECRET_KEY = process.env.SUPABASE_SECRET_KEY || "";
const SERVER_SECRET = process.env.KRETEK_SERVER_SECRET || "";
const CLIENT_ID = process.env.YOUTUBE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || "";
const CLIENT_SECRET = process.env.YOUTUBE_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET || "";
const REDIRECT_URI = process.env.YOUTUBE_REDIRECT_URI || "https://kretek.vercel.app/api/youtube/callback";
const APP_BASE_URL = (process.env.APP_BASE_URL || "https://kretek.vercel.app").replace(/\/$/, "");
const SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.readonly"
];

function json(res, status, body) {
  res.status(status).setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  return res.end(JSON.stringify(body));
}
function configOk() {
  return Boolean(SUPABASE_URL && PUBLISHABLE_KEY && SECRET_KEY && SERVER_SECRET.length >= 32 && CLIENT_ID && CLIENT_SECRET && REDIRECT_URI);
}
function keyFor(label) {
  if (SERVER_SECRET.length < 32) throw new Error("KRETEK_SERVER_SECRET belum dikonfigurasi dengan benar.");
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
async function supabaseRest(path, options = {}) {
  const response = await fetch(SUPABASE_URL + "/rest/v1/" + path, {
    ...options,
    headers: { apikey: SECRET_KEY, Authorization: "Bearer " + SECRET_KEY, "Content-Type": "application/json", ...(options.headers || {}) }
  });
  const body = await response.text();
  if (!response.ok) throw new Error("Penyimpanan koneksi YouTube gagal (" + response.status + "): " + body.slice(0, 300));
  return body ? JSON.parse(body) : null;
}
function hashState(state) {
  return crypto.createHash("sha256").update(state).digest("hex");
}
function encryptRefreshToken(token) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", keyFor("youtube-token-encryption"), iv);
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return {
    refresh_token_ciphertext: ciphertext.toString("base64"),
    refresh_token_iv: iv.toString("base64"),
    refresh_token_tag: cipher.getAuthTag().toString("base64")
  };
}
function decryptRefreshToken(row) {
  const decipher = crypto.createDecipheriv("aes-256-gcm", keyFor("youtube-token-encryption"), Buffer.from(row.refresh_token_iv, "base64"));
  decipher.setAuthTag(Buffer.from(row.refresh_token_tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(row.refresh_token_ciphertext, "base64")), decipher.final()
  ]).toString("utf8");
}
function redirect(res, status, reason) {
  const target = new URL("/", APP_BASE_URL);
  target.searchParams.set("youtube", status);
  if (reason) target.searchParams.set("reason", String(reason).slice(0, 160));
  res.statusCode = 302;
  res.setHeader("Location", target.toString());
  res.setHeader("Cache-Control", "no-store");
  return res.end();
}
module.exports = {
  json, configOk, requireUser, supabaseRest, hashState, encryptRefreshToken,
  decryptRefreshToken, redirect, CLIENT_ID, CLIENT_SECRET, REDIRECT_URI, SCOPES
};
