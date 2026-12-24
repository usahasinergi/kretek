const crypto = require("crypto");
const { json, CLIENT_ID } = require("../_lib/youtube");

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return json(res, 405, { error: "Method not allowed." });
  if (!CLIENT_ID) return json(res, 500, { error: "YouTube OAuth client ID is not configured." });
  const source = process.env.YOUTUBE_CLIENT_ID ? "YOUTUBE_CLIENT_ID" : "GOOGLE_CLIENT_ID";
  const fingerprint = crypto.createHash("sha256").update(CLIENT_ID).digest("hex").slice(0, 16);
  return json(res, 200, { source, fingerprint });
};
