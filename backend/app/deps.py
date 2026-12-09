"""
deps.py - Shared objects and FastAPI "dependencies".

A dependency is a function FastAPI runs before your route. For example
`user = Depends(current_user)` reads the Authorization header, checks the
JWT and gives the route the logged-in user (or answers 401 automatically).
"""
from fastapi import Depends, Header, HTTPException, Request

from .security import decode_token


def get_services(request: Request):
    """repo / store / renderer live on app.state (created in main.py)."""
    return request.app.state.services


def _user_from_header(authorization: str | None, services) -> dict | None:
    if not authorization or not authorization.lower().startswith("bearer "):
        return None
    user_id = decode_token(authorization.split(" ", 1)[1].strip())
    return services.repo.get_user(user_id) if user_id else None


def optional_user(authorization: str | None = Header(default=None), services=Depends(get_services)) -> dict | None:
    return _user_from_header(authorization, services)


def current_user(user: dict | None = Depends(optional_user)) -> dict:
    if not user:
        raise HTTPException(status_code=401, detail="Please log in first.")
    return user


def public_user(u: dict) -> dict:
    """Never send password hashes to the browser."""
    return {"id": u["id"], "name": u["name"], "email": u["email"], "createdAt": u["createdAt"]}
