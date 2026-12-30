# Evolution for Fire tablets

This Android project packages the built Evolution game for offline play. It needs an Android SDK with platform 35 and build tools, JDK 17 and Gradle 8.9 installed on the build computer. It uses the device's Android System WebView. Fire tablet support and Amazon Kids child-profile availability must be verified on the specific device.

1. In the Evolution repository run `npm install` and `npm run build`.
2. Run `node scripts/fire/prepare.mjs` to copy the built game into the project.
3. From `scripts/fire` run `gradle assembleDebug`. The debug APK is `app/build/outputs/apk/debug/app-debug.apk`.
4. Transfer and install the debug APK on an adult profile for testing. Test without Wi-Fi, then investigate the device's parental and installation settings for adding the app to a child profile.

The debug APK is intended for local testing. Distribution requires a signed release build. Installing an APK may be restricted by the specific Fire tablet or child profile. Progress is stored locally in the app and is separate from the browser version. Removing the app can remove that progress.

The app serves bundled assets at a local virtual HTTPS origin through WebView, without opening a network listener. External network requests are blocked. The Android system WebView must support WebGL and needs testing on the target hardware. First-time Android dependencies need network access during development, but the resulting app contains the game.
