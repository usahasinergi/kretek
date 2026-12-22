# Kretek Render Worker

Worker FFmpeg ini berjalan di mesin render milik Anda. Vercel hanya menjalankan website dan API; proses render video panjang dijalankan oleh worker ini.

## Penyimpanan Google Drive

Worker mengambil bahan produksi dari folder Google Drive Kretek dan mengirim MP4 hasil render ke folder `Video Jadi`.

Struktur folder yang dibuat oleh website:
- `Kretek/Audio`
- `Kretek/Thumbnail`
- `Kretek/Video Latar`
- `Kretek/Video Jadi`

## Persyaratan mesin render

- Docker dan FFmpeg (FFmpeg sudah dipasang di image Docker).
- Ruang disk kosong yang cukup untuk file sumber dan MP4 hasil render.
- Koneksi internet stabil.
- Worker harus tetap aktif untuk mengambil antrean.

## Environment variables worker

Atur variabel berikut secara privat pada mesin render atau secret manager. Jangan simpan nilai rahasia ke GitHub.

| Name | Value |
| --- | --- |
| `SUPABASE_URL` | `https://vcvqtwpwlknpxyzfjyck.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | Legacy service_role JWT dari Supabase API Keys (khusus server/worker) |
| `GOOGLE_CLIENT_ID` | OAuth Client ID dari Google Cloud |
| `GOOGLE_CLIENT_SECRET` | OAuth Client Secret dari Google Cloud |
| `KRETEK_SERVER_SECRET` | Nilai yang sama persis dengan Environment Variable Kretek di Vercel |

Catatan:
- `SUPABASE_SERVICE_ROLE_KEY` hanya untuk worker server pribadi. Jangan pernah masukkan ke website, browser, Android APK, atau repository.
- Gunakan legacy `service_role` JWT untuk worker ini, bukan publishable key.
- `KRETEK_SERVER_SECRET` harus sama persis dengan nilai yang dipakai API Vercel untuk mengenkripsi token Drive. Jika berbeda, worker tidak dapat membuka token.
- Jangan pernah commit file .env yang berisi nilai asli.

Contoh nama variabel tersedia di `.env.example`. File itu hanya berisi placeholder, bukan kredensial.

## Menjalankan worker

Build image dari folder ini:

```bash
docker build -t kretek-render-worker .
```

Jalankan dengan environment variables yang sudah diatur secara privat:

```bash
docker run -d --restart unless-stopped --name kretek-render-worker --env-file .env kretek-render-worker
```

Jangan unggah file `.env` ke GitHub.

## Alur pekerjaan

1. Worker mengambil satu pekerjaan tertua berstatus `queued` dari tabel `render_jobs`.
2. Worker membuka token Google Drive terenkripsi menggunakan `KRETEK_SERVER_SECRET`.
3. MP3, thumbnail, dan video latar diunduh dari Google Drive.
4. FFmpeg mengulang klip latar dan merender video 1920×1080, 30 fps, sampai durasi target.
5. MP4 diunggah ke folder `Kretek/Video Jadi`.
6. Baris pekerjaan diperbarui menjadi `completed` dengan `output_path` berformat `gdrive:<file-id>`.

Pekerjaan lama yang sumbernya masih berada di Supabase Storage tetap didukung dan hasilnya tetap diunggah ke Supabase Storage.

## Pengaturan opsional

- `POLL_MS`: jeda polling, default 5000 ms.
- `FFMPEG_PRESET`: default `veryfast`.
- `FFMPEG_CRF`: default `23`.

Satu instance worker memproses satu pekerjaan pada satu waktu. Jangan menjalankan beberapa poller identik sebelum mekanisme claim/locking antrean ditambahkan.
