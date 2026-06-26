from pydantic import BaseModel


class GithubExchangeRequest(BaseModel):
    """Sent by the extension after chrome.identity.launchWebAuthFlow gets the
    'code' query param back from GitHub's OAuth redirect."""

    code: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    github_username: str
    avatar_url: str | None = None
