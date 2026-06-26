from __future__ import annotations

import httpx
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import create_access_token, encrypt_token
from app.db.base import get_db
from app.db.models import User
from app.schemas.auth import GithubExchangeRequest, TokenResponse

router = APIRouter(prefix="/auth/github", tags=["auth"])

GITHUB_TOKEN_URL = "https://github.com/login/oauth/access_token"
GITHUB_USER_URL = "https://api.github.com/user"


@router.get("/client-id")
def get_client_id():
    """Lets the extension build the GitHub authorize URL without hardcoding the
    client id in extension source (still public, but keeps config in one place)."""
    if not settings.GITHUB_CLIENT_ID:
        raise HTTPException(status_code=500, detail="GITHUB_CLIENT_ID not configured on server")
    return {"client_id": settings.GITHUB_CLIENT_ID, "scope": "repo read:user"}


@router.post("/exchange", response_model=TokenResponse)
async def exchange_code(payload: GithubExchangeRequest, db: Session = Depends(get_db)):
    """Exchanges the OAuth 'code' (obtained via chrome.identity.launchWebAuthFlow on
    the extension side) for a GitHub access token, fetches the user's profile,
    upserts the user row, and returns our own JWT for subsequent API calls."""
    if not settings.GITHUB_CLIENT_ID or not settings.GITHUB_CLIENT_SECRET:
        raise HTTPException(status_code=500, detail="GitHub OAuth app not configured on server")

    async with httpx.AsyncClient(timeout=10.0) as client:
        token_resp = await client.post(
            GITHUB_TOKEN_URL,
            headers={"Accept": "application/json"},
            data={
                "client_id": settings.GITHUB_CLIENT_ID,
                "client_secret": settings.GITHUB_CLIENT_SECRET,
                "code": payload.code,
            },
        )
        token_data = token_resp.json()
        github_token = token_data.get("access_token")
        if not github_token:
            raise HTTPException(
                status_code=400,
                detail=f"GitHub OAuth exchange failed: {token_data.get('error_description', token_data)}",
            )

        user_resp = await client.get(
            GITHUB_USER_URL,
            headers={"Authorization": f"Bearer {github_token}", "Accept": "application/json"},
        )
        if user_resp.status_code != 200:
            raise HTTPException(status_code=400, detail="Failed to fetch GitHub user profile")
        profile = user_resp.json()

    github_id = profile["id"]
    username = profile["login"]
    avatar_url = profile.get("avatar_url")

    user = db.query(User).filter(User.github_id == github_id).one_or_none()
    encrypted = encrypt_token(github_token)
    if user is None:
        user = User(
            github_id=github_id,
            github_username=username,
            avatar_url=avatar_url,
            encrypted_github_token=encrypted,
        )
        db.add(user)
    else:
        user.github_username = username
        user.avatar_url = avatar_url
        user.encrypted_github_token = encrypted
    db.commit()
    db.refresh(user)

    jwt_token = create_access_token(subject=str(user.id))
    return TokenResponse(access_token=jwt_token, github_username=username, avatar_url=avatar_url)
