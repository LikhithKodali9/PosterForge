"""Auth routes: sign up, log in, who am I."""
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException

from ..config import settings
from ..deps import current_user, get_services, public_user
from ..emailer import send_welcome
from ..schemas import LoginIn, RegisterIn
from ..security import create_token, hash_password, verify_password
from ..services import new_id, now_iso

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/register", status_code=201)
def register(body: RegisterIn, background: BackgroundTasks, svc=Depends(get_services)):
    if svc.repo.get_user_by_email(body.email):
        raise HTTPException(status_code=409, detail="An account with this email already exists.")
    user = {"id": new_id("u"), "name": body.name, "email": body.email,
            "passwordHash": hash_password(body.password), "createdAt": now_iso()}
    svc.repo.create_user(user)
    # Runs after the response is sent, so sign-up stays fast even if email is slow.
    background.add_task(send_welcome, user)
    return {"user": public_user(user), "token": create_token(user["id"]), "welcomeEmail": settings.email_mode != "off"}


@router.post("/login")
def login(body: LoginIn, svc=Depends(get_services)):
    user = svc.repo.get_user_by_email(body.email.strip().lower())
    # Same message for "no such user" and "wrong password" (don't leak which emails exist).
    if not user or not verify_password(body.password, user["passwordHash"]):
        raise HTTPException(status_code=401, detail="Wrong email or password.")
    return {"user": public_user(user), "token": create_token(user["id"])}


@router.get("/me")
def me(user=Depends(current_user)):
    return public_user(user)
