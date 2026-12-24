const { json, requireUser } = require("./_lib/youtube");

const RAILWAY_ENDPOINT = "https://backboard.railway.com/graphql/v2";
const WORKSPACE_ID = "de236200-7dba-4b2a-a00a-23b1f3c5c18f";
const PROJECT_ID = "35321563-6d78-4ac5-95ca-f8725c3b67e9";

async function railwayQuery(query, variables) {
  const response = await fetch(RAILWAY_ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + process.env.RAILWAY_API_TOKEN,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ query, variables })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.errors?.length) {
    const message = result.errors?.[0]?.message || "Railway API tidak dapat dihubungi (" + response.status + ").";
    throw new Error(message);
  }
  return result.data || {};
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return json(res, 405, { error: "Metode tidak diizinkan." });
  try {
    await requireUser(req);
    if (!process.env.RAILWAY_API_TOKEN) {
      return json(res, 503, {
        configured: false,
        error: "Koneksi data Railway belum dikonfigurasi. Tambahkan RAILWAY_API_TOKEN sebagai Secret di Vercel."
      });
    }

    const query = `query EstimatedUsageForWorkspace(
      $measurements: [MetricMeasurement!]!,
      $workspaceId: String!,
      $includeDeleted: Boolean
    ) {
      estimatedUsage(
        measurements: $measurements,
        workspaceId: $workspaceId,
        includeDeleted: $includeDeleted
      ) {
        measurement
        estimatedValue
        projectId
      }
    }`;
    const data = await railwayQuery(query, {
      workspaceId: WORKSPACE_ID,
      includeDeleted: false,
      measurements: [
        "CPU_USAGE",
        "MEMORY_USAGE_GB",
        "NETWORK_RX_GB",
        "NETWORK_TX_GB",
        "DISK_USAGE_GB"
      ]
    });
    const rows = Array.isArray(data.estimatedUsage) ? data.estimatedUsage : [];
    const projectRows = rows.filter(row => row.projectId === PROJECT_ID);
    const pick = name => {
      const row = projectRows.find(item => item.measurement === name);
      return row && Number.isFinite(Number(row.estimatedValue)) ? Number(row.estimatedValue) : null;
    };
    return json(res, 200, {
      configured: true,
      creditBalance: null,
      currentBill: null,
      workerCost: null,
      cpu: pick("CPU_USAGE"),
      memory: pick("MEMORY_USAGE_GB"),
      networkIn: pick("NETWORK_RX_GB"),
      networkOut: pick("NETWORK_TX_GB"),
      disk: pick("DISK_USAGE_GB"),
      creditNote: "Saldo kredit memerlukan data billing Railway yang terpisah.",
      billNote: "Tagihan belum dihitung dari data resource ini.",
      resourceNote: "CPU dan RAM adalah estimasi pemakaian proyek, bukan biaya.",
      message: "Data resource Railway berhasil dimuat. Saldo dan tagihan menunggu integrasi billing.",
      updatedAt: new Date().toISOString()
    });
  } catch (error) {
    console.error("Railway usage read failed:", error.message);
    return json(res, error.statusCode || 502, {
      error: error.statusCode === 401 ? error.message : "Gagal membaca data Railway. Periksa token dan izin workspace."
    });
  }
};
