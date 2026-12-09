"""
schemas.py - Shapes of request bodies (validated automatically by FastAPI).

If a request doesn't match, FastAPI answers 422 with a helpful message
before our code even runs.
"""
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator


class RegisterIn(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    email: str = Field(min_length=5, max_length=120)
    password: str = Field(min_length=8, max_length=200)

    @field_validator("email")
    @classmethod
    def email_shape(cls, v: str) -> str:
        v = v.strip().lower()
        if "@" not in v or "." not in v.split("@")[-1] or " " in v:
            raise ValueError("Please enter a valid email.")
        return v

    @field_validator("name")
    @classmethod
    def clean_name(cls, v: str) -> str:
        return v.strip()


class LoginIn(BaseModel):
    email: str
    password: str


class PosterIn(BaseModel):
    title: str = Field(default="Untitled poster", max_length=80)
    doc: dict[str, Any]
    thumbnail: str | None = None  # optional data URL rendered by the browser (fallback)
    visibility: Literal["private", "public"] = "private"
    tags: list[str] = Field(default_factory=list, max_length=8)


class PosterPatch(BaseModel):
    title: str | None = Field(default=None, max_length=80)
    doc: dict[str, Any] | None = None
    thumbnail: str | None = None
    visibility: Literal["private", "public"] | None = None
    tags: list[str] | None = Field(default=None, max_length=8)


class PaletteIn(BaseModel):
    image: str  # data URL

