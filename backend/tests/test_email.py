"""Welcome email: content, the different sending modes, and the sign-up hook."""
import boto3
import pytest
from conftest import signup

from app import emailer
from app.config import Settings, settings


def test_welcome_email_content_is_escaped():
    subject, text, body = emailer.welcome_email("<script>Ada</script> Lovelace", "https://example.com/")
    assert "Welcome" in subject
    assert "https://example.com/#/new" in text
    assert "<script>" not in body and "&lt;script&gt;" in body


def test_signup_sends_welcome_email(client, monkeypatch):
    sent = []
    monkeypatch.setattr(emailer, "send_email", lambda to, subject, text, body: sent.append((to, subject)) or True)
    r = client.post("/api/auth/register", json={"name": "Ada", "email": "ada@example.com", "password": "supersecret"})
    assert r.status_code == 201 and r.json()["welcomeEmail"] is True
    assert sent == [("ada@example.com", "Welcome to PosterForge 🎨")]


def test_broken_mail_server_does_not_break_signup(client, monkeypatch):
    monkeypatch.setattr(settings, "email_mode", "smtp")
    monkeypatch.setattr(settings, "smtp_port", 1)  # nothing listens there
    headers, _ = signup(client)
    assert client.get("/api/auth/me", headers=headers).status_code == 200


def test_smtp_mode_uses_tls_and_login(monkeypatch):
    calls = {}

    class FakeSMTP:
        def __init__(self, host, port, timeout):
            calls["server"] = (host, port)
        def __enter__(self):
            return self
        def __exit__(self, *a):
            return False
        def starttls(self):
            calls["tls"] = True
        def login(self, user, password):
            calls["login"] = user
        def send_message(self, msg):
            calls["to"] = msg["To"]
            calls["html"] = msg.get_body(("html",)) is not None

    monkeypatch.setattr(emailer.smtplib, "SMTP", FakeSMTP)
    cfg = Settings()
    cfg.email_mode, cfg.smtp_host, cfg.smtp_port, cfg.smtp_tls = "smtp", "smtp.example.com", 587, True
    cfg.smtp_user, cfg.smtp_password = "me@example.com", "app-password"
    assert emailer.send_email("ada@example.com", "Hi", "text", "<b>html</b>", cfg=cfg)
    assert calls == {"server": ("smtp.example.com", 587), "tls": True, "login": "me@example.com",
                     "to": "ada@example.com", "html": True}


def test_ses_mode(monkeypatch):
    moto = pytest.importorskip("moto")
    for k, v in {"AWS_ACCESS_KEY_ID": "t", "AWS_SECRET_ACCESS_KEY": "t", "AWS_DEFAULT_REGION": "us-east-1"}.items():
        monkeypatch.setenv(k, v)
    with moto.mock_aws():
        boto3.client("ses", region_name="us-east-1").verify_email_identity(EmailAddress="no-reply@posterforge.dev")
        cfg = Settings()
        cfg.email_mode, cfg.email_from = "ses", "no-reply@posterforge.dev"
        assert emailer.send_email("ada@example.com", "Hi", "text", "<b>html</b>", cfg=cfg)


def test_off_mode_sends_nothing():
    cfg = Settings()
    cfg.email_mode = "off"
    assert emailer.send_email("a@b.co", "s", "t", "h", cfg=cfg) is False
