"""
emailer.py - Sends the "Welcome to PosterForge" email after sign-up.

    EMAIL_MODE=console  print the email to the server log (default, great for development)
    EMAIL_MODE=smtp     send through any SMTP server: Mailpit in docker-compose,
                        Gmail (with an App Password), Outlook, SendGrid, ...
    EMAIL_MODE=ses      send with Amazon SES (used on AWS; set up by Terraform)
    EMAIL_MODE=off      don't send anything

Emails are sent in the background AFTER the sign-up response, so a slow or
broken mail server never makes sign-up slow or fail.
"""
import html
import logging
import smtplib
from email.message import EmailMessage
from email.utils import parseaddr

from .config import settings

log = logging.getLogger("posterforge.email")


def welcome_email(name: str, site_url: str) -> tuple[str, str, str]:
    """Returns (subject, plain text, HTML). User input is HTML-escaped."""
    first = (name.split() or ["there"])[0]
    safe_first = html.escape(first)
    safe_url = html.escape(site_url, quote=True)
    subject = "Welcome to PosterForge 🎨"
    text = (
        f"Hi {first},\n\n"
        "Your PosterForge account is ready. You can now design posters, publish them\n"
        "to the gallery and share a live link so people watch your poster being made.\n\n"
        f"Start designing: {site_url}#/new\n\n"
        "Tips:\n"
        "- Double-click any text to edit it\n"
        "- Ctrl+Z to undo, Ctrl+S to save\n"
        "- Export as PNG or PDF from the Export menu\n\n"
        "Happy designing!\nThe PosterForge team\n\n"
        "You received this email because you created a PosterForge account with this address."
    )
    body = f"""<!DOCTYPE html>
<html><body style="margin:0;background:#f4f2fb;font-family:Inter,Segoe UI,Arial,sans-serif;color:#16142a">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px">
    <tr><td align="center">
      <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:18px;overflow:hidden">
        <tr><td style="background:linear-gradient(135deg,#7c5cff,#ff5c8a);background-color:#7c5cff;padding:36px 32px;color:#ffffff">
          <div style="font-size:14px;opacity:.9;font-weight:600">PosterForge</div>
          <h1 style="margin:10px 0 0;font-size:30px;line-height:1.15">Welcome, {safe_first}! 🎨</h1>
        </td></tr>
        <tr><td style="padding:28px 32px 8px;font-size:16px;line-height:1.6">
          <p style="margin:0 0 16px">Your account is ready. Design posters right in your browser, publish them to the
          gallery, and share a live link so people can watch your poster being made.</p>
          <p style="margin:24px 0"><a href="{safe_url}#/new" style="display:inline-block;background:#7c5cff;color:#ffffff;
            text-decoration:none;font-weight:700;padding:14px 26px;border-radius:999px">Start designing →</a></p>
          <p style="margin:0 0 6px;font-weight:700">Quick tips</p>
          <ul style="margin:0 0 16px;padding-left:20px;color:#55516e">
            <li>Double-click any text to edit it</li>
            <li><b>Ctrl+Z</b> to undo, <b>Ctrl+S</b> to save</li>
            <li>Export as PNG or PDF from the Export menu</li>
          </ul>
        </td></tr>
        <tr><td style="padding:16px 32px 28px;font-size:12px;color:#8b87a3;border-top:1px solid #eee">
          You received this email because you created a PosterForge account with this address.
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>"""
    return subject, text, body


def _message(to: str, subject: str, text: str, body: str) -> EmailMessage:
    msg = EmailMessage()
    msg["From"] = settings.email_from
    msg["To"] = to
    msg["Subject"] = subject
    msg.set_content(text)
    msg.add_alternative(body, subtype="html")
    return msg


def send_email(to: str, subject: str, text: str, body: str, cfg=settings) -> bool:
    """Send one email. Never raises: problems are logged instead."""
    mode = cfg.email_mode
    try:
        if mode == "off":
            return False
        if mode == "console":
            log.info("EMAIL (console mode) to=%s subject=%r\n%s", to, subject, text)
            return True
        if mode == "smtp":
            with smtplib.SMTP(cfg.smtp_host, cfg.smtp_port, timeout=10) as smtp:
                if cfg.smtp_tls:
                    smtp.starttls()
                if cfg.smtp_user:
                    smtp.login(cfg.smtp_user, cfg.smtp_password)
                smtp.send_message(_message(to, subject, text, body))
            log.info("Welcome email sent to %s via SMTP", to)
            return True
        if mode == "ses":
            import boto3
            ses = boto3.client("ses", region_name=cfg.aws_region)
            ses.send_email(
                Source=cfg.email_from,
                Destination={"ToAddresses": [to]},
                Message={
                    "Subject": {"Data": subject, "Charset": "UTF-8"},
                    "Body": {"Text": {"Data": text, "Charset": "UTF-8"}, "Html": {"Data": body, "Charset": "UTF-8"}},
                },
            )
            log.info("Welcome email sent to %s via SES", to)
            return True
        log.warning("Unknown EMAIL_MODE %r, email not sent", mode)
    except Exception as e:  # mail problems must never break sign-up
        log.warning("Could not send email to %s: %s", to, e)
    return False


def send_welcome(user: dict) -> bool:
    if not parseaddr(user["email"])[1]:
        return False
    subject, text, body = welcome_email(user["name"], settings.site_url)
    return send_email(user["email"], subject, text, body)
