const { json, requireUser, supabaseRest } = require("./_lib/google-drive");

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "Method tidak diizinkan." });
  try {
    const user = await requireUser(req);
    const token = process.env.GITHUB_ACTIONS_TOKEN || "";
    if (!token) return json(res, 503, { error: "Pemicu otomatis belum dikonfigurasi. Tambahkan GITHUB_ACTIONS_TOKEN di Vercel." });
    const jobId = req.body?.jobId;
    if (typeof jobId !== "string" || !/^[0-9a-f-]{36}$/i.test(jobId)) {
      return json(res, 400, { error: "ID pekerjaan tidak valid." });
    }
    const jobs = await supabaseRest("render_jobs?select=id&id=eq." + encodeURIComponent(jobId) + "&user_id=eq." + encodeURIComponent(user.id) + "&status=eq.queued");
    if (!jobs?.length) return json(res, 404, { error: "Pekerjaan antrean tidak ditemukan untuk akun ini." });

    const response = await fetch("https://api.github.com/repos/usahasinergi/kretek/actions/workflows/kretek-render.yml/dispatches", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ ref: "main" })
    });
    if (response.status !== 204) {
      const detail = await response.text();
      return json(res, 502, { error: "GitHub gagal memulai mesin render (" + response.status + "): " + detail.slice(0, 300) });
    }
    return json(res, 200, { ok: true, message: "Mesin render berhasil dipanggil." });
  } catch (error) {
    return json(res, error.statusCode || 500, { error: error.message || "Tidak dapat memanggil mesin render." });
  }
};
