"""
lambda_handler.py - Entry point for AWS Lambda.

API Gateway sends an HTTP event -> Mangum turns it into an ASGI request ->
our normal FastAPI app handles it. Same code runs locally and in the cloud.
(WebSockets need a long-running server, so on Lambda the frontend falls
back to same-browser live mode. See docs/ARCHITECTURE.md.)
"""
from mangum import Mangum

from app.main import app

handler = Mangum(app, lifespan="off")
