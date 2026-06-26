from pydantic import BaseModel

from app.schemas.problem import SolveResult


class RepoOut(BaseModel):
    full_name: str
    name: str
    private: bool
    default_branch: str


class UploadRequest(BaseModel):
    repo_full_name: str  # e.g. "ayush/leetcode-solutions"
    problem_slug: str
    problem_title: str
    folder_path: str | None = None  # defaults to "<slug>" at repo root if not given

    user_code: str
    user_code_language: str  # used to pick file extension for original.<ext>

    result: SolveResult  # the agent output: optimized code + guide, from /solve


class UploadedFile(BaseModel):
    path: str
    html_url: str


class UploadResponse(BaseModel):
    repo_full_name: str
    files: list[UploadedFile]
