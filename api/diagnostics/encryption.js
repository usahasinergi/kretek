const crypto = require("crypto");
const { json, CLIENT_ID } = require("../_lib/youtube");

const SERVER_SECRET = process.env.KRETEK_SERVER_SECRET || "";

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return json(res, 405, { error: "Method not allowed." });
  try {
    if (SERVER_SECRET.length < 32) return json(res, 500, { error: "Encryption configuration is incomplete." });
    const fingerprint = crypto.createHmac("sha256", SERVER_SECRET)
      .update("kretek:diagnostic-fingerprint:v1").digest("hex").slice(0, 16);
    const oauthFingerprint = CLIENT_ID
      ? crypto.createHash("sha256").update(CLIENT_ID).digest("hex").slice(0, 16)
      : null;
    const oauthSource = process.env.YOUTUBE_CLIENT_ID
      ? "YOUTUBE_CLIENT_ID"
      : (process.env.GOOGLE_CLIENT_ID ? "GOOGLE_CLIENT_ID" : "NOT_CONFIGURED");
    return json(res, 200, { fingerprint, oauthFingerprint, oauthSource });
  } catch (error) {
    return json(res, error.statusCode || 500, { error: error.message || "Diagnostic failed." });
  }
};
