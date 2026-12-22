const { configOk, supabaseRest, hashState, encryptRefreshToken, redirect, CLIENT_ID, CLIENT_SECRET, REDIRECT_URI, SCOPES } = require("../_lib/youtube");

module.exports = async function handler(req, res) {
  if (req.method !== "GET") { res.statusCode = 405; return res.end("Method tidak diizinkan."); }
  if (!configOk()) return redirect(res, "error", "youtube_configuration_missing");
  if (req.query.error) return redirect(res, "error", req.query.error);
  const code = typeof req.query.code === "string" ? req.query.code : "";
  const state = typeof req.query.state === "string" ? req.query.state : "";
  if (!code || !state) return redirect(res, "error", "missing_code_or_state");
  try {
    const stateHash = hashState(state);
    const rows = await supabaseRest("youtube_oauth_states?select=user_id,expires_at&state_hash=eq." + encodeURIComponent(stateHash));
    const stateRow = rows?.[0];
    await supabaseRest("youtube_oauth_states?state_hash=eq." + encodeURIComponent(stateHash), { method: "DELETE" });
    if (!stateRow || new Date(stateRow.expires_at).getTime() < Date.now()) return redirect(res, "error", "state_invalid_or_expired");

    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code, client_id: CLIENT_ID, client_secret: CLIENT_SECRET, redirect_uri: REDIRECT_URI, grant_type: "authorization_code" })
    });
    const tokens = await tokenResponse.json();
    if (!tokenResponse.ok || !tokens.access_token) return redirect(res, "error", tokens.error_description || tokens.error || "google_token_exchange_failed");
    if (!tokens.refresh_token) return redirect(res, "error", "refresh_token_missing_revoke_old_consent_and_retry");

    const [channelResponse, profileResponse] = await Promise.all([
      fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", { headers: { Authorization: "Bearer " + tokens.access_token } }),
      fetch("https://www.googleapis.com/oauth2/v2/userinfo", { headers: { Authorization: "Bearer " + tokens.access_token } })
    ]);
    const channelData = await channelResponse.json();
    const profile = await profileResponse.json().catch(() => ({}));
    const channel = channelData.items?.[0];
    if (!channel?.id) return redirect(res, "error", channelData.error?.message || "youtube_channel_not_found");
    const encrypted = encryptRefreshToken(tokens.refresh_token);
    const now = new Date().toISOString();
    await supabaseRest("youtube_connections?on_conflict=user_id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({
        user_id: stateRow.user_id,
        google_email: profile.email || null,
        channel_id: channel.id,
        channel_title: channel.snippet?.title || null,
        channel_handle: channel.snippet?.customUrl || null,
        ...encrypted,
        scopes: SCOPES,
        connected_at: now,
        updated_at: now
      })
    });
    return redirect(res, "connected");
  } catch (error) {
    console.error("YouTube OAuth callback failed", error);
    return redirect(res, "error", error.message || "callback_failed");
  }
};
