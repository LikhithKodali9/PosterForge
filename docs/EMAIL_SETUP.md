# Welcome emails 📬

When someone signs up, PosterForge sends them a "Welcome to PosterForge 🎨" email.
How it is sent depends on where the app runs:

| Where | Who sends the email | Setup |
|---|---|---|
| Live demo (GitHub Pages, demo mode) | **EmailJS** straight from the browser | Free account + 3 IDs in `frontend/js/config.js` |
| `docker compose up` | FastAPI → **Mailpit** (fake inbox) | Nothing. Open http://localhost:8025 |
| Your own server | FastAPI → any **SMTP** server (e.g. Gmail) | Environment variables |
| AWS (Terraform) | FastAPI Lambda → **Amazon SES** | `sender_email` in `terraform.tfvars` |

> Why not "just send it"? A static site (GitHub Pages) has no server, and browsers
> can't talk to mail servers. So either a backend sends it (FastAPI), or a
> service built for browsers sends it (EmailJS).

---

## 1. Live demo: EmailJS (free, about 5 minutes)

1. Create a free account at https://www.emailjs.com/ (200 emails/month free).
2. **Email Services → Add New Service → Gmail** → connect your Gmail → copy the **Service ID** (e.g. `service_ab12cd3`).
3. **Email Templates → Create New Template**:
   - **To Email:** `{{to_email}}`
   - **Subject:** `Welcome to PosterForge 🎨`
   - **Content** (click "Edit Content → Code Editor" to paste HTML):
     ```html
     <h2>Hi {{to_name}}, welcome to PosterForge! 🎨</h2>
     <p>Your account is ready. Start with a template, add text and shapes,
        then export a PNG or PDF or go live and share a link.</p>
     <p><a href="{{site_url}}">Make your first poster →</a></p>
     ```
   - Save, then copy the **Template ID** (e.g. `template_xy98zz`).
4. **Account → General** → copy your **Public Key**.
5. Paste the three values into `frontend/js/config.js`:
   ```js
   emailjs: {
     publicKey:  'YOUR_PUBLIC_KEY',
     serviceId:  'service_ab12cd3',
     templateId: 'template_xy98zz',
   },
   ```
6. Commit and push. Sign up on the live site with your real email: the welcome mail arrives in a few seconds (check spam the first time).

The public key is *meant* to be public (it only lets people use your template). To stop abuse,
in EmailJS go to **Account → Security** and allow only your site's domain
(`likhithkodali9.github.io`).

Guest accounts (`@demo.local`) never get an email.

## 2. Docker: Mailpit (see every email locally)

```bash
docker compose up --build
```
Sign up at http://localhost:5173 and open **http://localhost:8025**: the email is there.
Nothing leaves your laptop.

## 3. Real SMTP (e.g. Gmail) when running the API yourself

Gmail needs an **App Password** (Google Account → Security → 2-Step Verification → App passwords).

```bash
export EMAIL_MODE=smtp
export SMTP_HOST=smtp.gmail.com SMTP_PORT=587 SMTP_TLS=true
export SMTP_USER=you@gmail.com SMTP_PASSWORD='your-16-char-app-password'
export EMAIL_FROM='PosterForge <you@gmail.com>'
export SITE_URL=http://localhost:5500/
uvicorn app.main:app --reload
```
Never commit passwords. Keep them in environment variables or a `.env` file that is in `.gitignore`.

## 4. AWS: Amazon SES

In `infra/terraform/terraform.tfvars`:
```hcl
sender_email = "you@example.com"
```
Run `./infra/deploy.sh`. AWS emails a verification link to that address; click it.
The API Lambda then uses `EMAIL_MODE=ses`.

New SES accounts are in the **sandbox**: they can only send to addresses you have
verified. To email anyone, request production access in the SES console.

## Email modes (backend)

`EMAIL_MODE` = `console` (default, prints the email to the log) · `smtp` · `ses` · `off`.
The code is in `backend/app/emailer.py`. It runs as a FastAPI **background task**, so a slow
mail server never slows down sign-up, and a failed email never breaks sign-up.
