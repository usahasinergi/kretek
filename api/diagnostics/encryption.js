const crypto = require("crypto");
const { json, requireUser } = require("../_lib/youtube");

const SERVER_SECRET = process.env.KRETEK_SERVER_SECRET || "";

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return json(res, 405, { error: "Method not allowed." });
  try {
    await requireUser(req);
    if (SERVER_SECRET.length < 32) return json(res, 500, { error: "Encryption configuration is incomplete." });
    const fingerprint = crypto.createHmac("sha256", SERVER_SECRET)
      .update("kretek:diagnostic-fingerprint:v1").digest("hex").slice(0, 16);
    return json(res, 200, { fingerprint });
  } catch (error) {
    return json(res, error.statusCode || 500, { error: error.message || "Diagnostic failed." });
  }
};
