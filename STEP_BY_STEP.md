# PosterForge: step-by-step guide

This guide walks you through running, understanding, changing and deploying PosterForge.
Read it top to bottom the first time. Every step says what you should see.

---

## Part 0: What you need

| Tool | Needed for | Install check |
|---|---|---|
| A browser (Chrome, Edge, Firefox) | everything | - |
| Git | cloning / pushing | `git --version` |
| Python 3.11+ | backend, local web server | `python3 --version` (Windows: `py --version`) |
| Java 17+ and Maven | Java renderer | `java -version`, `mvn -v` |
| Node.js 18+ (optional) | frontend unit tests | `node -v` |
| Docker Desktop (optional) | run everything with one command | `docker --version` |
| AWS account + AWS CLI + Terraform (optional) | cloud deploy | see `docs/DEPLOY_AWS.md` |

---

## Part 1: Run the frontend in 1 minute (no backend)

```bash
git clone https://github.com/LikhithKodali9/PosterForge.git
cd PosterForge/frontend
python3 -m http.server 5500
```

Open http://localhost:5500. You'll see the landing page with a **Demo mode** badge in the top bar.

1. Click **Start designing** → **Continue as guest (demo)**.
2. Pick a template, for example *Neon Nights*.
3. Click the big title and drag it. Pink guide lines appear when it lines up with the centre.
4. Double-click the title to edit the text in place. Press `Esc` when done.
5. Press `Ctrl+Z` to undo. Notice the status "All changes saved" in the top bar.
6. Click **Export → PDF**. You get a real PDF file.
7. Click **Share**, turn on **Public in gallery**, copy the link, and open it in a **new tab**. Move something in the editor tab: the other tab updates live and shows a red **LIVE** badge.

> Why does this work without a server? `js/api/local.js` pretends to be the backend and stores everything in `localStorage`. Live mode uses `BroadcastChannel`, which lets tabs talk to each other.

---

## Part 2: Run the Java renderer

```bash
cd renderer
mvn package                         # compiles, runs 16 tests, builds target/posterforge-renderer.jar
java -jar target/posterforge-renderer.jar
```

You should see `PosterForge renderer listening on http://localhost:8080`. Check http://localhost:8080/health.

Try the command-line mode with a poster file. In Part 1, use **Export → JSON**, then:
```bash
java -jar target/posterforge-renderer.jar render ~/Downloads/neon-nights.json neon.png 0.5
```
Open `neon.png`. It's your poster, drawn by Java.

---

## Part 3: Run the Python API

In a new terminal:

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate            # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
pytest                               # 18 tests should pass
uvicorn app.main:app --reload --port 8000
```

Open http://localhost:8000/docs. FastAPI generates interactive API docs from the code. Try `GET /api/health`: `"renderer": "up"` means it can reach the Java service from Part 2.

Data is saved in `backend/data/` (an SQLite database + thumbnail files). Delete that folder to start fresh.

---

## Part 4: Connect the frontend to the API

Keep both servers running and open:

```
http://localhost:5500/?api=http://localhost:8000
```

The badge now says **Server**. Sign up with a real account, make a poster, publish it, and look at the gallery: the thumbnail now comes from the **Java renderer**. Its URL ends in `/files/thumbs/...png`.

Open the poster link in a **different browser** (or a private window). Live updates now travel over a **WebSocket** through the Python server.

To go back to demo mode: `http://localhost:5500/?api=local`.

---

## Part 5: Everything with Docker (optional)

```bash
docker compose up --build
```

| URL | What |
|---|---|
| http://localhost:5173 | frontend (nginx) already pointing at the API |
| http://localhost:8000/docs | API docs |
| http://localhost:8080/health | renderer |
| http://localhost:8025 | Mailpit inbox: sign up and the welcome email shows up here |

Stop with `Ctrl+C`; `docker compose down -v` also deletes the saved data.

---

### Welcome emails on the live site
Follow [docs/EMAIL_SETUP.md](docs/EMAIL_SETUP.md) part 1 (EmailJS, free, about 5 minutes) and paste the 3 IDs into `frontend/js/config.js`.

---

## Part 6: Understand the code (suggested reading order)

1. `frontend/js/core/model.js`: what a poster *is* (JSON with layers).
2. `frontend/js/core/render.js`: how that JSON becomes pixels on a canvas.
3. `frontend/js/core/geometry.js`: the maths for clicking, resizing and rotating.
4. `frontend/js/editor.js`: start at `onPointerDown`, `onPointerMove` and `commit()`.
5. `frontend/js/app.js`: the router and pages.
6. `backend/app/routes/posters.py`, then `services.py` and `repos/sqlite_repo.py`.
7. `renderer/src/main/java/dev/posterforge/renderer/PosterRenderer.java`: compare it with `render.js`.
8. `infra/terraform/*.tf`: each file has comments explaining the AWS resources.

Then read `docs/ARCHITECTURE.md`.

---

## Part 7: Make it yours (small exercises)

**Change the brand colour.** In `frontend/css/tokens.css` change `--accent` and `--accent-grad`. The whole UI updates.

**Add a template.** In `frontend/js/templates.js`, copy one entry of `TEMPLATES`, give it a new `id` and `name`, and change the layers. It appears on the landing page, in the "New poster" dialog and in the editor's Templates tab.

**Add a new shape (e.g. a hexagon).**
1. `model.js`: add `'hexagon'` to `LAYER_TYPES` and give it defaults in `createLayer`.
2. `render.js`: draw its path in `shapePath()`.
3. `PosterRenderer.java`: add the same path in `shapeOf()`.
4. `editor.js`: add it to the Elements list in `renderLeft()`, and `ui/ui.js`: add an icon.
5. `backend/app/services.py`: add it to `LAYER_TYPES`.
6. Add a test in `frontend/tests/core.test.js` and `PosterRendererTest.java`.

**Update your details.** Your name and links are in the Author section of `README.md`, `LICENSE` and the footer of `frontend/index.html`.

---

## Part 8: Publish on GitHub (already done for you)

The repository is public at https://github.com/LikhithKodali9/PosterForge and the demo is on GitHub Pages:
https://likhithkodali9.github.io/PosterForge/

How it works: Pages serves the repo root. `index.html` at the root redirects to `frontend/`, and the empty `.nojekyll` file tells GitHub not to process the files with Jekyll.

To push your own changes later:
```bash
git add .
git commit -m "Describe what you changed"
git push
```
Pages updates about a minute later. GitHub Actions (`.github/workflows/ci.yml`) runs all tests on every push. Check the **Actions** tab.

If you ever need to turn Pages on again: repo **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)` → Save**.

---

## Part 9: Deploy to AWS

Follow `docs/DEPLOY_AWS.md`. In short:
```bash
aws configure
./infra/deploy.sh
```
Put the printed CloudFront URL into the README's "AWS deployment" line.

---

## Part 10: Prepare for interviews

Read `docs/INTERVIEW.md`. Practise explaining:
- how clicking a rotated shape works,
- why poster JSON lives in S3 while metadata lives in DynamoDB,
- what happens when the Java renderer is down,
- how you'd scale live collaboration to many servers.
