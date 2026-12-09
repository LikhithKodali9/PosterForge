# Putting PosterForge on Google Play and the App Store 📱

PosterForge is a website, so the stores need it wrapped in a real app.
The `mobile/` folder does that with **[Capacitor](https://capacitorjs.com/)**: it packs a
copy of `frontend/` into a native Android app and a native iOS app. It's the same
code, so you only maintain one website.

```
frontend/  ──npm run sync──▶  mobile/www  ──▶  mobile/android  (Android Studio / GitHub Actions)
                                          └─▶  mobile/ios      (Xcode on your Mac)
```

What's different inside the app (all automatic):
- No "Install app" button and no service worker, because it's already installed and ships its own files.
- **Export** (PNG/JPG/PDF/JSON) opens the phone's **share sheet** (Save Image, Files, WhatsApp…),
  because phone web views ignore normal downloads (`ui.downloadBlob` → `nativeSave`).
- Links in welcome emails point to the public website (`siteUrl` in `frontend/js/config.js`).
- App id: `io.github.likhithkodali9.posterforge` (this can never change after the first upload).

---

## Costs and rules (checked December 2026)

| | Google Play | Apple App Store |
|---|---|---|
| Account | **US$25 once** | **US$99 per year** |
| ID check | Government ID + card in your legal name | Apple ID with two-factor auth, legal name |
| Before going public | New personal accounts: a **closed test with at least 12 testers for 14 days** in a row | App Review (usually 1-3 days) |
| What you need | Any computer (GitHub builds the app for you) | **A Mac with Xcode** |

Heads up for Apple: their review guidelines (4.2 "Minimum Functionality") reject apps that are
"just a website". PosterForge has a real offline editor, exports through the share sheet and
uses the photo library, which helps. Still, mention that it works offline and
show the editor in your screenshots.

---

## Android / Google Play

### 1. Try the app on your phone (free, today)
1. Every push builds the app on GitHub: **Actions → Mobile app → latest run → Artifacts**.
2. Download **posterforge-debug-apk**, unzip it, and send the `.apk` to your Android phone.
3. Open it and allow "Install unknown apps". PosterForge is now on your phone.

### 2. Create your signing key (once, keep it forever)
Google Play needs every update signed with the **same key**. If you lose it, you can't update the app.
On your Mac (Java is needed: `brew install openjdk`):
```bash
keytool -genkeypair -v -keystore posterforge-release.keystore -alias posterforge \
  -keyalg RSA -keysize 2048 -validity 10000
base64 -i posterforge-release.keystore | pbcopy   # copies it for the next step
```
Back up the `.keystore` file and passwords somewhere safe (a password manager), **not** in the repo.

### 3. Give the key to GitHub (Settings → Secrets and variables → Actions → New repository secret)
| Secret name | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | paste (what `pbcopy` copied) |
| `ANDROID_KEYSTORE_PASSWORD` | the keystore password |
| `ANDROID_KEY_ALIAS` | `posterforge` |
| `ANDROID_KEY_PASSWORD` | the key password (often the same) |

Run **Actions → Mobile app → Run workflow**. The **posterforge-play-bundle** artifact is now a signed `.aab`.

### 4. Google Play Console
1. Sign up at https://play.google.com/console, pay US$25, verify your ID.
2. **Create app** → name PosterForge, App, Free.
3. Fill in **App content**: privacy policy URL (you can use a page on your GitHub Pages site),
   ads = no, content rating questionnaire, target audience, data safety (accounts are stored on the device
   only; the email address is sent to EmailJS for the welcome email).
4. **Store listing**: short + full description, the 512×512 icon (`frontend/icons/icon-512.png`),
   a 1024×500 feature graphic, and at least 2 phone screenshots (`docs/screenshots/mobile.png` is a start).
5. **Testing → Closed testing** → upload the `.aab` → add 12+ testers (friends' Gmail addresses) →
   keep them in for 14 days.
6. **Apply for production access**, then **Production → Create release** → upload the newest `.aab`.

Every new push gives a bigger `versionCode` (the GitHub run number), so new bundles upload fine.

---

## iPhone / App Store (needs your Mac)

1. Install **Xcode** from the Mac App Store and **Node.js 24+** (https://nodejs.org).
2. In the repo:
   ```bash
   cd mobile
   npm install
   npm run ios          # copies the website in and opens Xcode
   ```
3. In Xcode: click **App** (left) → **Signing & Capabilities** → choose your Team (your Apple ID).
   Plug in your iPhone, pick it at the top, and press ▶️ to run it on your phone (free, no paid account needed).
4. Join the **Apple Developer Program** (US$99/year) at https://developer.apple.com/programs/.
5. In **App Store Connect** (https://appstoreconnect.apple.com) → **My Apps → +** → bundle id
   `io.github.likhithkodali9.posterforge`.
6. In Xcode: **Product → Archive** → **Distribute App → App Store Connect → Upload**.
7. In App Store Connect add screenshots (6.9" iPhone), description, privacy policy URL, and
   App Privacy answers (same as Google's data safety), then **Submit for Review**.
8. Optional: **TestFlight** lets friends test before the public release.

---

## Updating the apps
Change the website in `frontend/` as usual, then:
- Android: push → download the new `.aab` from Actions → upload a new release in Play Console.
- iOS: `cd mobile && npm run ios` → in Xcode raise **Build** number → Archive → Upload.

## Change the icon or splash screen
Replace the PNGs in `mobile/assets/` (icon 1024×1024, splash 2732×2732), then:
```bash
cd mobile && npm run icons && npx cap sync
```
