# Kretek Android

Android application shell for the Kretek Studio web workspace.

- Package: `com.usahasinergi.kretek`
- Minimum Android: 7.0 (API 24)
- Build: GitHub Actions workflow `.github/workflows/android-apk.yml`
- The app opens the Kretek website and supports selecting/uploading media files from Android.

The GitHub Pages site must be enabled before the APK can load the production URL:
`https://usahasinergi.github.io/kretek/`

After the first successful Actions run, download the `kretek-android-debug` artifact from the workflow run to install the debug APK.

APK build workflow is configured in GitHub Actions; open Actions → Build Kretek Android APK to inspect the latest build.
