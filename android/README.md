# KRETEK Android

Native Android companion app for KRETEK Video Studio.

- Kotlin + Jetpack Compose.
- Minimum Android 8.0 (API 26); intended for Android 10 and newer.
- Uses the existing KRETEK Supabase project for email/password authentication and render-job data.
- Native navigation: Dashboard, Produksi, Antrean Produksi, Video Jadi, Pengaturan.
- Android launcher icon uses the KRETEK gold K/play logo mark on the dark brand background.
- GitHub Actions builds a debug APK and uploads it as the `kretek-android-debug-apk` artifact.

The existing website, Google Drive connection, separate YouTube connection, and server-side renderer are kept intact. Long video rendering remains on the existing KRETEK server; the Android app is a controller.

## Build from GitHub

Open the repository's Actions tab, select **Build KRETEK Android APK**, and choose **Run workflow**. When the workflow succeeds, download the `kretek-android-debug-apk` artifact from that run and install the APK on the Android phone.

The current native app stage includes sign-in and live read-only views of render jobs. Native media selection, uploads to the existing Drive API, production submission, YouTube actions, and deletion controls are the next integration work.
