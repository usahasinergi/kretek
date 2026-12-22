import { createClient } from "@supabase/supabase-js";
import { spawn } from "node:child_process";
import { createReadStream, createWriteStream } from "node:fs";
import { stat, writeFile } from "node:fs/promises";
import { Upload } from "tus-js-client";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID, createHmac, createDecipheriv } from "node:crypto";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import https from "node:https";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const BUCKET = "kretek-media";
const POLL_MS = Number(process.env.POLL_MS || 5000);
const SERVER_SECRET = process.env.KRETEK_SERVER_SECRET || "";
const WORKER_ID = process.env.WORKER_ID || `kretek-${process.env.GITHUB_RUN_ID || randomUUID()}`;
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || "";
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || "";
if (!SUPABASE_URL || !SERVICE_KEY) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
let busy = false, stopping = false;

function driveKey() {
  if (SERVER_SECRET.length < 32) throw new Error("KRETEK_SERVER_SECRET (min 32 chars) is required on the render worker.");
  return createHmac("sha256", SERVER_SECRET).update("kretek:drive-token-encryption").digest();
}
function decryptRefreshToken(row) {
  const decipher = createDecipheriv("aes-256-gcm", driveKey(), Buffer.from(row.refresh_token_iv, "base64"));
  decipher.setAuthTag(Buffer.from(row.refresh_token_tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(row.refresh_token_ciphertext, "base64")), decipher.final()]).toString("utf8");
}
async function getDriveAuth(userId) {
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) throw new Error("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are required on the render worker.");
  const { data: row, error } = await db.from("google_drive_connections").select("*").eq("user_id", userId).single();
  if (error || !row) throw new Error("Koneksi Google Drive untuk akun ini tidak ditemukan.");
  const refreshToken = decryptRefreshToken(row);
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: GOOGLE_CLIENT_ID, client_secret: GOOGLE_CLIENT_SECRET, refresh_token: refreshToken, grant_type: "refresh_token" })
  });
  const tokens = await response.json();
  if (!response.ok || !tokens.access_token) throw new Error(tokens.error_description || tokens.error || "Gagal memperbarui token Google Drive.");
  return { accessToken: tokens.access_token, connection: row };
}
async function download(path, destination, accessToken) {
  if (path?.startsWith("gdrive:")) {
    const fileId = path.slice(7);
    const response = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId) + "?alt=media", {
      headers: { Authorization: "Bearer " + accessToken }
    });
    if (!response.ok || !response.body) throw new Error("Google Drive gagal mengunduh file " + fileId + " (" + response.status + ").");
    await pipeline(Readable.fromWeb(response.body), createWriteStream(destination));
    return;
  }
  const { data, error } = await db.storage.from(BUCKET).download(path);
  if (error) throw error;
  await writeFile(destination, Buffer.from(await data.arrayBuffer()));
}
async function update(id, fields) {
  const { data, error } = await db.from("render_jobs")
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("worker_id", WORKER_ID)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Worker kehilangan klaim atas pekerjaan render ini.");
}
function runFfmpeg(args, onProgress) {
  return new Promise((resolve, reject) => {
    const proc = spawn("ffmpeg", args, { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "", pending = "";
    proc.stdout.setEncoding("utf8");
    proc.stdout.on("data", chunk => {
      pending += chunk;
      const lines = pending.split(/\r?\n/); pending = lines.pop() || "";
      for (const line of lines) {
        const [key, value] = line.split("=");
        if (key === "out_time_ms" && value) onProgress(Number(value) / 1000000);
      }
    });
    proc.stderr.setEncoding("utf8");
    proc.stderr.on("data", chunk => { stderr = (stderr + chunk).slice(-12000); });
    proc.on("error", reject);
    proc.on("close", code => code === 0 ? resolve() : reject(new Error("FFmpeg exit " + code + ": " + stderr.slice(-2500))));
  });
}
async function uploadDriveOutput(localPath, folderId, accessToken) {
  if (!folderId) throw new Error("Folder Video Jadi belum dibuat di Google Drive. Buka Pengaturan lalu siapkan folder Drive.");
  const fileInfo = await stat(localPath);
  const start = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,webViewLink", {
    method: "POST",
    headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": "video/mp4", "X-Upload-Content-Length": String(fileInfo.size) },
    body: JSON.stringify({ name: "Kretek-" + new Date().toISOString().replace(/[:.]/g, "-") + ".mp4", parents: [folderId] })
  });
  if (!start.ok) throw new Error("Google Drive gagal menyiapkan video jadi (" + start.status + "): " + (await start.text()).slice(0, 500));
  const uploadUrl = start.headers.get("location");
  if (!uploadUrl) throw new Error("Google Drive tidak memberikan alamat upload video.");
  return new Promise((resolve, reject) => {
    const request = https.request(new URL(uploadUrl), {
      method: "PUT",
      headers: { "Content-Type": "video/mp4", "Content-Length": String(fileInfo.size) }
    }, response => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", chunk => body += chunk);
      response.on("end", () => {
        if (response.statusCode < 200 || response.statusCode >= 300) return reject(new Error("Upload video ke Drive gagal (" + response.statusCode + "): " + body.slice(0, 500)));
        try { resolve(JSON.parse(body)); } catch { reject(new Error("Respons akhir Google Drive tidak valid.")); }
      });
    });
    request.on("error", reject);
    createReadStream(localPath).on("error", reject).pipe(request);
  });
}
async function processJob(job) {
  if (Number(job.duration_hours) === 8) {
    await update(job.id, { status: "failed", worker_id: null, heartbeat_at: null, error_message: "Akun harus di-upgrade untuk menggunakan durasi 8 jam. Durasi maksimal saat ini 6 jam." });
    console.warn("Blocked 8-hour job; account upgrade required:", job.id);
    return;
  }
  let dir;
  let heartbeat;
  try {
    dir = await mkdtemp(join(tmpdir(), "kretek-"));
    const background = join(dir, "background.mp4"), thumbnail = join(dir, "thumbnail"), output = join(dir, "finished.mp4");
    heartbeat = setInterval(async () => {
      const { data, error } = await db.from("render_jobs")
        .update({ heartbeat_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq("id", job.id)
        .eq("worker_id", WORKER_ID)
        .eq("status", "processing")
        .select("id")
        .maybeSingle();
      if (error) console.error("Heartbeat update failed:", error.message);
      else if (!data) console.warn("Worker heartbeat no longer owns job:", job.id);
    }, 120000);
    heartbeat.unref?.();
    let audioPaths;
    try { const parsed = JSON.parse(job.audio_path); audioPaths = Array.isArray(parsed) ? parsed : [job.audio_path]; }
    catch { audioPaths = [job.audio_path]; }
    if (!audioPaths.length || audioPaths.length > 5 || audioPaths.some(path => typeof path !== "string" || !path)) throw new Error("Daftar file musik tidak valid (maksimal 5 file).");
    const needsDrive = [...audioPaths, job.background_path, job.thumbnail_path].some(path => path?.startsWith("gdrive:"));
    const drive = needsDrive ? await getDriveAuth(job.user_id) : null;
    const audioFiles = audioPaths.map((_, i) => join(dir, "audio-" + (i + 1) + ".audio"));
    await Promise.all([
      ...audioPaths.map((path, i) => download(path, audioFiles[i], drive?.accessToken)),
      download(job.background_path, background, drive?.accessToken),
      download(job.thumbnail_path, thumbnail, drive?.accessToken)
    ]);
    const seconds = Number(job.duration_hours) * 3600;
    // Gabungkan semua musik sekali sesuai urutan slot, lalu loop seluruh playlist.
    const playlist = join(dir, "playlist.m4a");
    const playlistArgs = ["-hide_banner","-y"];
    for (const audioFile of audioFiles) playlistArgs.push("-i", audioFile);
    const normalize = audioFiles.map((_, i) => "[" + i + ":a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,asetpts=PTS-STARTPTS[a" + i + "]").join(";");
    const labels = audioFiles.map((_, i) => "[a" + i + "]").join("");
    playlistArgs.push(
      "-filter_complex", normalize + ";" + labels + "concat=n=" + audioFiles.length + ":v=0:a=1[aout]",
      "-map","[aout]","-vn","-c:a","aac","-b:a","192k","-ar","48000",
      "-movflags","+faststart",playlist
    );
    await runFfmpeg(playlistArgs, () => {});
    const args = ["-hide_banner","-y","-stream_loop","-1","-i",background,"-stream_loop","-1","-i",playlist];
    args.push("-map","0:v:0","-map","1:a:0",
      "-t",String(seconds),
      "-vf","scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30",
      "-c:v","libx264","-preset",process.env.FFMPEG_PRESET || "veryfast","-crf",process.env.FFMPEG_CRF || "23",
      "-pix_fmt","yuv420p","-c:a","aac","-b:a","192k","-ar","48000",
      "-movflags","+faststart","-progress","pipe:1","-nostats",output
    );
    await runFfmpeg(args, async elapsed => {
      const pct = Math.min(98, Math.max(1, Math.floor(elapsed / seconds * 100)));
      if (pct > (job._lastProgress || 1)) { job._lastProgress = pct; await update(job.id, { progress: pct }).catch(err => console.error("progress update:",err.message)); }
    });
    let outputPath;
    if (drive) {
      const uploaded = await uploadDriveOutput(output, drive.connection.output_folder_id, drive.accessToken);
      outputPath = "gdrive:" + uploaded.id;
    } else {
      const legacyPath = job.user_id + "/outputs/" + job.id + "-" + randomUUID() + ".mp4";
      const fileInfo = await stat(output);
      const projectId = new URL(SUPABASE_URL).hostname.split(".")[0];
      await new Promise((resolve, reject) => {
        const upload = new Upload(createReadStream(output), {
          endpoint: `https://${projectId}.storage.supabase.co/storage/v1/upload/resumable`, uploadSize: fileInfo.size,
          chunkSize: 6 * 1024 * 1024, retryDelays: [0,3000,5000,10000,20000],
          headers: { authorization: `Bearer ${SERVICE_KEY}`, apikey: SERVICE_KEY, "x-upsert": "false" },
          uploadDataDuringCreation: true, removeFingerprintOnSuccess: true,
          metadata: { bucketName: BUCKET, objectName: legacyPath, contentType: "video/mp4", cacheControl: "3600" },
          onError: reject, onSuccess: resolve
        });
        upload.start();
      });
      outputPath = legacyPath;
    }
    const outputBytes = (await stat(output)).size;
    await update(job.id, { status: "completed", progress: 100, output_path: outputPath, completed_at: new Date().toISOString(), worker_id: null, heartbeat_at: null, error_message: null });
    console.log("Completed", job.id, outputBytes, "bytes", outputPath);
  } catch (error) {
    console.error("Job failed", job.id, error);
    await update(job.id, { status: "failed", worker_id: null, heartbeat_at: null, error_message: String(error.message || error).slice(0,1000) }).catch(console.error);
  } finally {
    if (heartbeat) clearInterval(heartbeat);
    if (dir) await rm(dir, { recursive: true, force: true }).catch(()=>{});
  }
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function recoverStaleJobs() {
  const { data, error } = await db.rpc("recover_stale_render_jobs", { p_stale_minutes: 90 });
  if (error) throw error;
  if (data) console.warn("Recovered stale render jobs:", data);
}

async function poll() {
  if (busy || stopping) return false;
  busy = true;
  try {
    const { data, error } = await db.rpc("claim_next_render_job", { p_worker_id: WORKER_ID });
    if (error) throw error;
    if (data?.[0]) {
      console.log("Claimed render job:", data[0].id, "worker:", WORKER_ID);
      await processJob(data[0]);
      return true;
    }
    return false;
  } catch (error) {
    console.error("Worker poll error:", error.message);
    return false;
  } finally { busy = false; }
}
await recoverStaleJobs();

if (process.argv.includes("--once")) {
  console.log("Kretek worker: checking one queued render job.");
  await poll();
  console.log("Kretek one-shot worker finished.");
} else {
  const idleExitMs = Number(process.env.IDLE_EXIT_MS || 350000);
  let idleSince = Date.now();
  let worked = false;
  const stop = () => { stopping = true; };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  console.log("Kretek continuous worker started. Poll interval:", POLL_MS, "ms; idle exit:", idleExitMs, "ms.");
  while (!stopping) {
    const foundJob = await poll();
    if (foundJob) {
      worked = true;
      idleSince = Date.now();
    } else if (Date.now() - idleSince >= idleExitMs) {
      console.log("No queued render jobs; worker exiting after idle period.");
      break;
    }
    if (!stopping) await sleep(POLL_MS);
  }
  console.log("Kretek continuous worker stopped.", worked ? "At least one job was processed." : "No jobs were found.");
}
