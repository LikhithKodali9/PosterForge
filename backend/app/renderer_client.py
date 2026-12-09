"""
renderer_client.py - Calls the Java rendering service.

    mode "http"   -> POST http://renderer:8080/render   (docker-compose / local)
    mode "lambda" -> invoke the Java AWS Lambda function directly
    mode "off"    -> always unavailable (the API falls back gracefully)

If the renderer is down we raise RendererUnavailable, and the routes fall
back to the thumbnail the browser sent. The app keeps working either way.
"""
import base64
import json

import httpx
from starlette.concurrency import run_in_threadpool

from .config import settings


class RendererUnavailable(Exception):
    pass


class RendererClient:
    def __init__(self, cfg=settings):
        self.cfg = cfg
        self._lambda = None

    async def _call(self, action: str, payload: dict) -> dict:
        mode = self.cfg.renderer_mode
        if mode == "http":
            try:
                async with httpx.AsyncClient(timeout=self.cfg.renderer_timeout) as client:
                    r = await client.post(f"{self.cfg.renderer_url.rstrip('/')}/{action}", json=payload)
            except httpx.HTTPError as e:
                raise RendererUnavailable(str(e)) from e
            if r.status_code != 200:
                raise RendererUnavailable(f"renderer answered {r.status_code}: {r.text[:200]}")
            return r.json()
        if mode == "lambda":
            return await run_in_threadpool(self._invoke_lambda, action, payload)
        raise RendererUnavailable("renderer is turned off")

    def _invoke_lambda(self, action: str, payload: dict) -> dict:
        import boto3
        if self._lambda is None:
            self._lambda = boto3.client("lambda", region_name=self.cfg.aws_region)
        try:
            res = self._lambda.invoke(FunctionName=self.cfg.renderer_function,
                                      Payload=json.dumps({"action": action, **payload}).encode())
            body = json.loads(res["Payload"].read())
        except Exception as e:  # network, permissions, timeout...
            raise RendererUnavailable(str(e)) from e
        if res.get("FunctionError") or "error" in body:
            raise RendererUnavailable(str(body.get("error") or body))
        return body

    async def render_png(self, doc: dict, scale: float = 1.0, max_side: int | None = None) -> bytes:
        payload = {"doc": doc, "scale": scale, "format": "png"}
        if max_side:
            payload["maxSide"] = max_side
        data = await self._call("render", payload)
        return base64.b64decode(data["imageBase64"])

    async def palette(self, image_bytes: bytes, k: int = 5) -> list[str]:
        data = await self._call("palette", {"imageBase64": base64.b64encode(image_bytes).decode(), "k": k})
        return data["colors"]

    async def health(self) -> bool:
        try:
            if self.cfg.renderer_mode == "http":
                async with httpx.AsyncClient(timeout=2) as client:
                    return (await client.get(f"{self.cfg.renderer_url.rstrip('/')}/health")).status_code == 200
            return self.cfg.renderer_mode == "lambda"
        except httpx.HTTPError:
            return False
