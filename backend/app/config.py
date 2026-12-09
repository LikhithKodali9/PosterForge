"""
config.py - All settings come from environment variables.

Locally you don't need to set anything: the defaults use SQLite + a local
folder. On AWS, Terraform sets STORAGE_BACKEND=aws and the table/bucket names.
"""
import os
from dataclasses import dataclass, field


def _env(name: str, default: str = "") -> str:
    return os.environ.get(name, default)


@dataclass
class Settings:
    # "local" = SQLite + files on disk, "aws" = DynamoDB + S3
    storage_backend: str = field(default_factory=lambda: _env("STORAGE_BACKEND", "local"))
    data_dir: str = field(default_factory=lambda: _env("DATA_DIR", "./data"))

    # Security
    jwt_secret: str = field(default_factory=lambda: _env("JWT_SECRET", "dev-only-change-me-please-32-chars!!"))
    jwt_days: int = field(default_factory=lambda: int(_env("JWT_DAYS", "7")))
    password_iterations: int = field(default_factory=lambda: int(_env("PASSWORD_ITERATIONS", "200000")))
    cors_origins: list = field(default_factory=lambda: [o.strip() for o in _env("CORS_ORIGINS", "*").split(",") if o.strip()])

    # Where browsers download thumbnails from (local: this API, AWS: CloudFront)
    public_base_url: str = field(default_factory=lambda: _env("PUBLIC_BASE_URL", "http://localhost:8000"))
    assets_base_url: str = field(default_factory=lambda: _env("ASSETS_BASE_URL", ""))

    # AWS resource names (only used when storage_backend == "aws")
    aws_region: str = field(default_factory=lambda: _env("AWS_REGION", "us-east-1"))
    users_table: str = field(default_factory=lambda: _env("USERS_TABLE", "posterforge-users"))
    posters_table: str = field(default_factory=lambda: _env("POSTERS_TABLE", "posterforge-posters"))
    likes_table: str = field(default_factory=lambda: _env("LIKES_TABLE", "posterforge-likes"))
    assets_bucket: str = field(default_factory=lambda: _env("ASSETS_BUCKET", ""))

    # Java renderer: "http" (docker-compose), "lambda" (AWS) or "off"
    renderer_mode: str = field(default_factory=lambda: _env("RENDERER_MODE", "http"))
    renderer_url: str = field(default_factory=lambda: _env("RENDERER_URL", "http://localhost:8080"))
    renderer_function: str = field(default_factory=lambda: _env("RENDERER_FUNCTION", "posterforge-renderer"))
    renderer_timeout: float = field(default_factory=lambda: float(_env("RENDERER_TIMEOUT", "15")))

    # Email (welcome email on sign-up)
    # "console" = print to the log (default), "smtp" = any mail server, "ses" = Amazon SES, "off"
    email_mode: str = field(default_factory=lambda: _env("EMAIL_MODE", "console"))
    email_from: str = field(default_factory=lambda: _env("EMAIL_FROM", "PosterForge <no-reply@posterforge.local>"))
    smtp_host: str = field(default_factory=lambda: _env("SMTP_HOST", "localhost"))
    smtp_port: int = field(default_factory=lambda: int(_env("SMTP_PORT", "1025")))
    smtp_user: str = field(default_factory=lambda: _env("SMTP_USER", ""))
    smtp_password: str = field(default_factory=lambda: _env("SMTP_PASSWORD", ""))
    smtp_tls: bool = field(default_factory=lambda: _env("SMTP_TLS", "false").lower() == "true")
    site_url: str = field(default_factory=lambda: _env("SITE_URL", "https://likhithkodali9.github.io/PosterForge/"))

    # Limits
    max_doc_bytes: int = 4_000_000

    def files_base_url(self) -> str:
        """Base URL for stored files (thumbnails)."""
        return self.assets_base_url or f"{self.public_base_url.rstrip('/')}/files"


settings = Settings()
