"""
storage.py - Stores files: poster JSON documents and thumbnail images.

    LocalBlobStore - writes into ./data/files (served at /files by FastAPI)
    S3BlobStore    - writes into an S3 bucket (served by CloudFront on AWS)

Keys look like "docs/<poster id>.json" or "thumbs/<poster id>.png".
"""
import os
import re

from .config import settings

SAFE_KEY = re.compile(r"^[a-zA-Z0-9_\-/.]+$")


def _check(key: str) -> str:
    # Never let a key escape the storage folder (e.g. "../../etc/passwd").
    if not SAFE_KEY.match(key) or ".." in key or key.startswith("/"):
        raise ValueError(f"Unsafe storage key: {key!r}")
    return key


class LocalBlobStore:
    def __init__(self, root: str):
        self.root = os.path.abspath(root)
        os.makedirs(self.root, exist_ok=True)

    def _path(self, key: str) -> str:
        return os.path.join(self.root, _check(key))

    def put(self, key: str, data: bytes, content_type: str = "application/octet-stream") -> None:
        path = self._path(key)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        tmp = path + ".tmp"
        with open(tmp, "wb") as f:
            f.write(data)
        os.replace(tmp, path)  # atomic: readers never see half-written files

    def get(self, key: str) -> bytes | None:
        try:
            with open(self._path(key), "rb") as f:
                return f.read()
        except FileNotFoundError:
            return None

    def delete(self, key: str) -> None:
        try:
            os.remove(self._path(key))
        except FileNotFoundError:
            pass


class S3BlobStore:
    def __init__(self, bucket: str, region: str):
        import boto3
        self.bucket = bucket
        self.s3 = boto3.client("s3", region_name=region)

    def put(self, key: str, data: bytes, content_type: str = "application/octet-stream") -> None:
        self.s3.put_object(Bucket=self.bucket, Key=_check(key), Body=data, ContentType=content_type,
                           CacheControl="public, max-age=31536000, immutable" if key.startswith("thumbs/") else "no-cache")

    def get(self, key: str) -> bytes | None:
        try:
            return self.s3.get_object(Bucket=self.bucket, Key=_check(key))["Body"].read()
        except self.s3.exceptions.NoSuchKey:
            return None

    def delete(self, key: str) -> None:
        self.s3.delete_object(Bucket=self.bucket, Key=_check(key))


def make_store():
    if settings.storage_backend == "aws":
        return S3BlobStore(settings.assets_bucket, settings.aws_region)
    return LocalBlobStore(os.path.join(settings.data_dir, "files"))
