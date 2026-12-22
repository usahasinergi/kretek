import { createClient } from "@supabase/supabase-js";
import { spawn } from "node:child_process";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Upload } from "tus-js-client";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

const URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const BUCKET = "kretek-media";
const POLL_MS = Number(process.env.POLL_MS || 5000);
if (!URL || !SERVICE_KEY) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
const db = createClient(URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
let busy = false, stopping = false;

async function download(path, destination) {
  const { data, error } = await db.storage.from(BUCKET).download(path);
  if (error) throw error;
  await writeFile(destination, Buffer.from(await data.arrayBuffer()));
}
async function update(id, fields) {
  const { error } = await db.from("render_jobs").update({ ...fields, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw error;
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
async function resumableUpload(localPath, objectPath, jobId) {
  const fileInfo = await stat(localPath);
  const projectId = new URL(URL).hostname.split(".")[0];
  return new Promise((resolve, reject) => {
    const upload = new Upload(createReadStream(localPath), {
      endpoint: `https://${projectId}.storage.supabase.co/storage/v1/upload/resumable`,
      uploadSize: fileInfo.size,
      chunkSize: 6 * 1024 * 1024,
      retryDelays: [0, 3000, 5000, 10000, 20000],
      headers: { authorization: `Bearer ${SERVICE_KEY}`, apikey: SERVICE_KEY, "x-upsert": "false" },
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      metadata: { bucketName: BUCKET, objectName: objectPath, contentType: "video/mp4", cacheControl: "3600" },
      onError: reject,
      onProgress: (sent, total) => {
        const pct = Math.min(99, 95 + Math.floor((sent / total) * 4));
        update(jobId, { progress: pct }).catch(err => console.error("upload progress:", err.message));
      },
      onSuccess: () => resolve()
    });
    upload.start();
  });
}
async function processJob(job) {
  const dir = await mkdtemp(join(tmpdir(), "kretek-"));
  const audio = join(dir, "audio.mp3"), background = join(dir, "background.mp4"), thumbnail = join(dir, "thumbnail"), output = join(dir, "finished.mp4");
  try {
    await update(job.id, { status: "processing", progress: 1, error_message: null });
    await Promise.all([
      download(job.audio_path, audio),
      download(job.background_path, background),
      download(job.thumbnail_path, thumbnail)
    ]);
    const seconds = Number(job.duration_hours) * 3600;
    const args = [
      "-hide_banner","-y","-stream_loop","-1","-i",background,"-i",audio,
      "-map","0:v:0","-map","1:a:0","-t",String(seconds),"-shortest",
      "-vf","scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30",
      "-c:v","libx264","-preset",process.env.FFMPEG_PRESET || "veryfast","-crf",process.env.FFMPEG_CRF || "23",
      "-pix_fmt","yuv420p","-c:a","aac","-b:a","192k","-ar","48000",
      "-movflags","+faststart","-progress","pipe:1","-nostats",output
    ];
    await runFfmpeg(args, async elapsed => {
      const pct = Math.min(98, Math.max(1, Math.floor(elapsed / seconds * 100)));
      if (pct > (job._lastProgress || 1)) { job._lastProgress = pct; await update(job.id, { progress: pct }).catch(err => console.error("progress update:",err.message)); }
    });
    const outputPath = job.user_id + "/outputs/" + job.id + "-" + randomUUID() + ".mp4";
    await resumableUpload(output, outputPath, job.id);
    const outputBytes = (await stat(output)).size;
    await update(job.id, { status: "completed", progress: 100, output_path: outputPath, completed_at: new Date().toISOString(), error_message: null });
    console.log("Completed", job.id, outputBytes, "bytes");
  } catch (error) {
    console.error("Job failed", job.id, error);
    await update(job.id, { status: "failed", error_message: String(error.message || error).slice(0,1000) }).catch(console.error);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(()=>{});
  }
}
async function poll() {
  if (busy || stopping) return;
  busy = true;
  try {
    const { data, error } = await db.from("render_jobs").select("*").eq("status","queued").order("created_at",{ascending:true}).limit(1);
    if (error) throw error;
    if (data?.[0]) await processJob(data[0]);
  } catch (error) { console.error("Worker poll error:", error.message); }
  finally { busy = false; }
}
console.log("Kretek render worker started. Poll interval:", POLL_MS);
const timer = setInterval(poll, POLL_MS);
await poll();
process.on("SIGTERM",()=>{stopping=true;clearInterval(timer)});
process.on("SIGINT",()=>{stopping=true;clearInterval(timer)});
