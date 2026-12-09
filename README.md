# PosterForge 🎨 Live poster design studio

> Design posters in the browser, share a link, and watch people see every change **live**.
> A full-stack portfolio project: **HTML · CSS · JavaScript** frontend, **Python (FastAPI)** API,
> **Java** rendering service and **AWS** infrastructure as code (Terraform).

[![CI](https://github.com/LikhithKodali9/PosterForge/actions/workflows/ci.yml/badge.svg)](https://github.com/LikhithKodali9/PosterForge/actions/workflows/ci.yml)
![HTML](https://img.shields.io/badge/HTML5-E34F26?logo=html5&logoColor=white)
![CSS](https://img.shields.io/badge/CSS3-1572B6?logo=css3&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?logo=javascript&logoColor=black)
![Python](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![Java](https://img.shields.io/badge/Java_17+-ED8B00?logo=openjdk&logoColor=white)
![AWS](https://img.shields.io/badge/AWS-232F3E?logo=amazonwebservices&logoColor=white)
![Terraform](https://img.shields.io/badge/Terraform-7B42BC?logo=terraform&logoColor=white)

**🔗 Live demo:** https://likhithkodali9.github.io/PosterForge/ (static demo mode, data stays in your browser)
**🔗 AWS deployment:** `https://YOUR-CLOUDFRONT-DOMAIN.cloudfront.net` (after you run `infra/deploy.sh`)

![PosterForge demo](docs/screenshots/demo.gif)

---

## ✨ Features

| | |
|---|---|
| 🖌️ **Canvas editor built from scratch** | Text, rectangles, circles, triangles, stars, lines and images. Move, resize (8 handles) and rotate with the mouse. Smart guides snap to edges and centres. |
| 🌈 **Gradients & colour tools** | Solid, linear and radial fills with up to 5 colour stops. Drop shadows, opacity, corner radius. **Palette from image** with k-means clustering. |
| 🧱 **Layers** | Drag-and-drop reordering, hide/show, lock, rename, bring to front / send to back. |
| ↩️ **Undo / redo** | Snapshot history with smart merging (one slider drag = one undo step). |
| 💾 **Autosave** | Saves 1.5 s after you stop editing, with a live save-status indicator. |
| 🔴 **Live collaboration** | WebSockets broadcast changes and cursors. Share a link and viewers watch the poster being made in real time. |
| 📤 **Export** | PNG (1× and 2×), JPG, **PDF (hand-written PDF generator, no libraries)**, JSON, plus server-side PNG rendered by the Java service. |
| 🌍 **Gallery** | Publish posters, search, filter by tag, sort by popular/newest, like, and **remix** someone else's design. |
| 🔐 **Accounts** | Sign up / log in with JWT auth and PBKDF2 password hashing. |
| 📬 **Welcome emails** | New users get a styled welcome email: Amazon SES on AWS, any SMTP server (Mailpit inbox in Docker), or EmailJS on the static demo. Sent as a background task so sign-up stays fast. See [docs/EMAIL_SETUP.md](docs/EMAIL_SETUP.md). |
| 🌓 **Polished UI/UX** | Design tokens, dark & light themes, responsive down to phones, skeleton loaders, empty & error states, toasts, keyboard shortcuts, reduced-motion support. |
| 📲 **Installable app (PWA)** | Install it on your phone or laptop from the browser ("Install app" button). It opens in its own window, has a home-screen icon and works offline (service worker). |
| 📱 **Android & iPhone apps** | The same site wrapped with Capacitor (`mobile/`). GitHub Actions builds the Android APK and Play Store bundle on every push; exports open the phone's share sheet. See [docs/APP_STORES.md](docs/APP_STORES.md). |
| 📴 **Works with no server** | "Demo mode" stores everything in `localStorage`, so the same frontend runs on GitHub Pages. |

## 📸 Screenshots

| Landing | Editor |
|---|---|
| ![Landing](docs/screenshots/landing.png) | ![Editor](docs/screenshots/editor.png) |
| **Gallery** | **Live view (another browser watching)** |
| ![Gallery](docs/screenshots/gallery.png) | ![Live view](docs/screenshots/live-view.png) |
| **Gradients & properties** | **Light theme** |
| ![Gradients](docs/screenshots/editor-gradient.png) | ![Light theme](docs/screenshots/dashboard-light.png) |

<p align="center"><img src="docs/screenshots/mobile.png" width="520" alt="Mobile"></p>

**Same posters, drawn on the server by the Java renderer (Java2D):**
![Java renders](docs/screenshots/java-renders.png)

## 🏗️ Architecture

```mermaid
flowchart LR
    subgraph Browser["Browser (HTML · CSS · JS)"]
        UI[Editor + Gallery UI]
        Engine[Canvas render engine]
        Local[(localStorage<br/>demo mode)]
    end

    subgraph AWS["AWS (Terraform)"]
        CF[CloudFront CDN]
        S3site[(S3: website)]
        S3assets[(S3: poster JSON<br/>+ thumbnails)]
        APIGW[API Gateway<br/>HTTP API]
        API[Lambda: Python FastAPI]
        Renderer[Lambda: Java renderer]
        DDB[(DynamoDB:<br/>users, posters, likes)]
    end

    UI --> Engine
    UI -- demo mode --> Local
    UI -- HTTPS --> CF
    CF -- "/*" --> S3site
    CF -- "/thumbs/*" --> S3assets
    CF -- "/api/*" --> APIGW --> API
    API --> DDB
    API --> S3assets
    API -- "render / palette" --> Renderer
```

Locally the same pieces run with **docker-compose**: nginx (frontend) → FastAPI (SQLite + local files, WebSockets) → Java renderer (HTTP).

- **Frontend** (`frontend/`): no framework and no build step. A shared JSON *poster document* is drawn by `js/core/render.js`. The editor (`js/editor.js`) uses two stacked canvases: one for the poster, one for handles, guides and live cursors.
- **Python API** (`backend/`): FastAPI with a **repository pattern** (`SqliteRepo` locally, `DynamoRepo` on AWS) and a blob store (local folder or S3). Runs on Lambda through Mangum.
- **Java renderer** (`renderer/`): draws the same poster JSON with Java2D, using the same fonts and maths as the browser. It makes trusted gallery thumbnails, print-quality PNGs and k-means colour palettes. One jar works as an HTTP service **and** an AWS Lambda.
- **Infrastructure** (`infra/terraform/`): S3 + CloudFront (Origin Access Control), DynamoDB (on-demand, with GSIs), two Lambdas, API Gateway, least-privilege IAM, CloudWatch logs.

More detail is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## 🚀 Run it

### 1. Frontend only (zero setup)
```bash
cd frontend
python3 -m http.server 5500      # open http://localhost:5500
```

### 2. Full stack with Docker
```bash
docker compose up --build
# Frontend http://localhost:5173 · API docs http://localhost:8000/docs · Renderer http://localhost:8080/health
```

### 3. Full stack without Docker
```bash
# Java renderer
cd renderer && mvn package && java -jar target/posterforge-renderer.jar        # :8080

# Python API (new terminal)
cd backend && python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt && uvicorn app.main:app --reload --port 8000

# Frontend (new terminal)
cd frontend && python3 -m http.server 5500
# open http://localhost:5500/?api=http://localhost:8000   (use ?api=local to go back to demo mode)
```

### 4. Deploy to AWS
```bash
aws configure            # your own AWS account
./infra/deploy.sh        # builds, runs Terraform, uploads the site, prints your URL
./infra/deploy.sh destroy
```
See [docs/DEPLOY_AWS.md](docs/DEPLOY_AWS.md) for the step-by-step guide and cost notes.

## 🧪 Tests

| Part | Command | What's covered |
|---|---|---|
| Frontend | `node --test frontend/tests/*.test.js` | document model, undo/redo, rotated hit-testing, resize maths, smart guides, PDF writer, palette |
| Python | `cd backend && pytest` | auth, CRUD, permissions, validation, gallery search/likes/remix, WebSocket rooms, DynamoDB repo (via moto) |
| Java | `cd renderer && mvn test` | shapes, rotation, gradients, text, images, shadows, size limits, palette, HTTP server, Lambda handler |
| Terraform | `terraform fmt -check && terraform validate` | infrastructure syntax |

All of them run on every push with GitHub Actions ([ci.yml](.github/workflows/ci.yml)).

## 📁 Project structure
```
PosterForge/
├── frontend/            HTML, CSS (design tokens), JS editor, demo mode, JS tests
│   ├── js/core/         model, history, geometry, render, pdf, palette (pure + tested)
│   ├── js/api/          local.js (demo) and http.js (server) share one interface
│   └── js/editor.js     the editor
├── backend/             FastAPI app, repositories (SQLite / DynamoDB), WebSockets, pytest
├── renderer/            Java 17+ renderer: Java2D drawing, k-means palette, HTTP + Lambda
├── infra/               Terraform for AWS + deploy.sh
├── mobile/             Capacitor: Android + iOS apps for Google Play and the App Store
├── docs/                architecture, AWS guide, interview notes, screenshots
└── docker-compose.yml
```

## 📲 Install as an app
Open the live site, then:
- **Chrome / Edge (Windows, Mac, Android):** click **Install app** in the top bar, or the install icon in the address bar.
- **iPhone / iPad (Safari):** tap **Share → Add to Home Screen**.

How it works: `frontend/manifest.json` describes the app (name, icons, colours), `frontend/sw.js` caches the files so it works offline, and `frontend/js/pwa.js` shows the install button. Change `CACHE_NAME` in `sw.js` whenever you update the site.

## 📱 Google Play & App Store
`mobile/` turns the website into real Android and iOS apps with Capacitor. Every push builds an installable APK in **Actions → Mobile app → Artifacts**. The steps to publish (fees, signing key, store listings) are in [docs/APP_STORES.md](docs/APP_STORES.md).

## 📬 Welcome emails
The live demo can't send email on its own (GitHub Pages has no server). Add a free EmailJS account and paste 3 IDs into `frontend/js/config.js`, and every new sign-up gets a welcome email. With Docker, open http://localhost:8025 to see the emails in Mailpit. On AWS, set `sender_email` and Amazon SES sends them. Full steps: [docs/EMAIL_SETUP.md](docs/EMAIL_SETUP.md).

## ⌨️ Keyboard shortcuts
`Ctrl+Z` undo · `Ctrl+Shift+Z` redo · `Ctrl+S` save · `Ctrl+D` duplicate · `Ctrl+C / Ctrl+V` copy/paste layer · `Del` delete · arrows nudge (`Shift` = 10px) · `Enter` edit text · `[` `]` reorder · `T / R / O` add text/rect/circle · hold `Shift` keep ratio / snap rotation · hold `Alt` disable snapping · `?` all shortcuts.

## 🧠 What I learned
See [docs/INTERVIEW.md](docs/INTERVIEW.md) for design decisions, trade-offs and talking points.

## 👤 Author
**Likhith Kodali** · [GitHub](https://github.com/LikhithKodali9) · [LinkedIn](https://www.linkedin.com/in/kodali-venkata-likhith/)

Fonts bundled with the renderer are under the SIL Open Font License (see `renderer/src/main/resources/fonts/README.md`). Project code is MIT licensed.
