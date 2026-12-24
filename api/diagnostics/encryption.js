const crypto = require("crypto");
const { json, CLIENT_ID } = require("../_lib/youtube");

const SERVER_SECRET = process.env.KRETEK_SERVER_SECRET || "";
function safeFingerprint(value) {
  return value ? crypto.createHash("sha256").update(value).digest("hex").slice(0, 16) : null;
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return json(res, 405, { error: "Method not allowed." });
  try {
    if (SERVER_SECRET.length < 32) return json(res, 500, { error: "Encryption configuration is incomplete." });
    const fingerprint = crypto.createHmac("sha256", SERVER_SECRET)
      .update("kretek:diagnostic-fingerprint:v1").digest("hex").slice(0, 16);
    const youtubeClientIdFingerprint = safeFingerprint(process.env.YOUTUBE_CLIENT_ID || "");
    const googleClientIdFingerprint = safeFingerprint(process.env.GOOGLE_CLIENT_ID || "");
    const oauthFingerprint = CLIENT_ID ? safeFingerprint(CLIENT_ID) : null;
    const oauthSource = process.env.YOUTUBE_CLIENT_ID
      ? "YOUTUBE_CLIENT_ID"
      : (process.env.GOOGLE_CLIENT_ID ? "GOOGLE_CLIENT_ID" : "NOT_CONFIGURED");
    return json(res, 200, {
      fingerprint,
      oauthFingerprint,
      oauthSource,
      youtubeClientIdFingerprint,
      googleClientIdFingerprint
    });
  } catch (error) {
    return json(res, error.statusCode || 500, { error: error.message || "Diagnostic failed." });
  }
};
