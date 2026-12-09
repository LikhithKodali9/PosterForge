# PosterForge architecture

## 1. The core idea: one poster format, three renderers

Everything revolves around a **poster document**, a plain JSON object:

```json
{
  "version": 1, "width": 1080, "height": 1350,
  "background": { "type": "linear", "angle": 160, "stops": [{ "offset": 0, "color": "#1a0b3d" }, { "offset": 1, "color": "#07060f" }] },
  "layers": [
    { "id": "l_x1", "type": "text", "x": 80, "y": 860, "w": 920, "h": 374, "rotation": 0, "opacity": 1,
      "text": "NEON\nNIGHTS", "fontFamily": "Bebas Neue", "fontSize": 220, "fill": "#ffffff", "align": "center" }
  ]
}
```

- `x, y, w, h` describe the box **before** rotation; `rotation` (degrees) is applied around the centre.
- A *paint* is a colour string or a `linear` / `radial` gradient.
- Layers are drawn in order: the last layer is on top.

The same document is drawn by:

| Where | Code | Used for |
|---|---|---|
| Browser | `frontend/js/core/render.js` (Canvas 2D) | editor, thumbnails in demo mode, PNG/JPG/PDF export |
| Server | `renderer/.../PosterRenderer.java` (Java2D) | trusted gallery thumbnails, print PNG, palettes |
| Validation | `model.js` `validateDocument()` + Python `validate_doc()` | the API refuses broken or oversized posters |

The gradient maths, star points and word-wrapping are written the same way in both languages, and the renderer bundles the same open-source fonts as the editor, so server thumbnails match what you designed.

## 2. Frontend

No framework and no bundler: plain `<script>` files that share a `PF` namespace, loaded in dependency order by `index.html`.

```
config.js         where is the API? (empty = demo mode; ?api=... switches)
core/model.js     create/validate/normalise documents, layer helpers   ← unit tested
core/history.js   undo/redo snapshots with merging                     ← unit tested
core/geometry.js  rotated hit-testing, resize handles, snapping        ← unit tested
core/render.js    draw a document on a canvas
core/pdf.js       minimal PDF writer (JPEG embedded with DCTDecode)    ← unit tested
core/palette.js   k-means colour extraction                            ← unit tested
api/local.js      demo backend (localStorage)  ┐ same methods,
api/http.js       real backend (fetch + JWT)   ┘ chosen by api/index.js
live.js           WebSocket or BroadcastChannel live sessions
editor.js         the editor (state, pointer input, panels, export)
app.js            hash router + landing, gallery, dashboard, poster pages
```

**Editor rendering.** Two stacked canvases. The bottom one draws the poster at `zoom × devicePixelRatio` so it's sharp on retina screens. The top "overlay" draws selection handles, smart guides and remote cursors. Redraws are batched with `requestAnimationFrame`, so many events per frame cause only one paint.

**Pointer maths.** To test whether the mouse is inside a rotated layer, the mouse point is rotated *backwards* around the layer's centre and then checked against a normal rectangle. Resizing works the same way in the layer's local frame, then the new centre is rotated back, so the opposite edge stays pinned even on rotated layers.

**Undo/redo.** Each finished change pushes a JSON snapshot. Edits with the same key within 600 ms (e.g. dragging a slider) replace the last entry, so one gesture = one undo step. Snapshots are simple and bug-proof. For very large documents a command/patch-based history would use less memory.

**Design system.** `css/tokens.css` defines colours, type scale, spacing, radii, shadows and motion as CSS variables. The light and dark themes only swap variables. Components never hard-code colours.

## 3. Python API

```
app/main.py            creates the FastAPI app, CORS, routers, /files in local mode
app/config.py          settings from environment variables
app/security.py        PBKDF2 password hashing + JWT (HS256)
app/schemas.py         request validation (pydantic)
app/repos/             repository pattern: SqliteRepo | DynamoRepo (same methods)
app/storage.py         blob store: local folder | S3
app/renderer_client.py calls the Java renderer over HTTP or Lambda invoke
app/services.py        poster rules: validation, thumbnails, permissions
app/routes/            auth, posters, gallery, live (WebSocket)
lambda_handler.py      Mangum adapter for AWS Lambda
```

**Why metadata and documents are stored separately.** DynamoDB items are limited to 400 KB, and posters with images can be bigger. Small, queryable metadata (title, owner, likes, visibility) goes into the database. The full document goes into S3 (or a local folder). This is a common pattern for "big blob + searchable index".

**Thumbnails.** On every save, the API asks the Java renderer for a 480 px PNG. If the renderer is unavailable, it falls back to the JPEG thumbnail the browser sent with the request, so the app degrades gracefully instead of failing. Thumbnail keys contain a random suffix, so CloudFront can cache them forever.

**Permissions.** Private posters return **404** (not 403) to non-owners, so their existence isn't leaked. Only owners may update or delete. In live rooms, only the owner may broadcast document changes. Viewers can only send cursors, and the server overwrites the sender identity so it can't be spoofed.

**Likes.** A `likes` table (userId + posterId) guarantees one like per user. The counter on the poster is updated atomically (`ADD likes :d` in DynamoDB).

## 4. Live collaboration

```
Owner tab ──ws──▶ FastAPI room (poster id) ──ws──▶ viewers / other owner tabs
             { type: "doc", doc }      { type: "cursor", x, y }      { type: "presence", peers }
```

- **Server mode:** WebSocket endpoint `/ws/posters/{id}`. Rooms are kept in memory, which works for one server process. To scale out, publish messages through Redis pub/sub or use API Gateway WebSocket APIs with a DynamoDB connections table.
- **Demo mode / Lambda:** `BroadcastChannel` syncs tabs in the same browser. If a WebSocket can't connect (API Gateway HTTP APIs don't support them), the client falls back to this automatically.
- **Conflicts:** last-write-wins on the whole document, which is fine for one designer with an audience. True multi-author editing would use a CRDT such as Yjs.

## 5. Java renderer

- `PosterRenderer` mirrors `render.js`: paints, rotation via `AffineTransform`, word wrapping with `FontMetrics`, `cover`/`contain` images, drop shadows (render to an offscreen image → blur the alpha with three box-blur passes ≈ Gaussian → tint).
- **Security:** only `data:` image URLs are decoded. Remote URLs are never fetched, which prevents SSRF (e.g. reaching `169.254.169.254` metadata). Output size is capped at 4096×4096 and request bodies at 8 MB.
- `RenderService` contains the logic. `RendererApp` exposes it over HTTP (JDK built-in server, no framework) and `LambdaHandler` exposes it to AWS Lambda, so it's one codebase with two deployment targets.

## 6. AWS

| Resource | Why |
|---|---|
| S3 (site) + CloudFront | Global CDN with HTTPS for the static frontend. Buckets stay private through Origin Access Control. |
| S3 (assets) | Poster JSON and thumbnails, encrypted at rest. |
| CloudFront `/api/*` → API Gateway | Same domain for site and API, so the browser needs no CORS preflight. |
| Lambda (Python) | The FastAPI app with no servers to manage. It scales to zero. |
| Lambda (Java 21, SnapStart) | The renderer. SnapStart cuts Java cold starts. |
| DynamoDB (on-demand) | Users, posters (GSIs for "by owner" and "public"), likes. Pay per request. |
| IAM | Least privilege: the API may only touch its own tables, its bucket and invoke the renderer. |
| CloudWatch Logs | 14-day retention for both functions. |
