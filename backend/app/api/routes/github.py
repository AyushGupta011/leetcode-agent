from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.security import decrypt_token
from app.db.base import get_db
from app.db.models import SolvedProblem, User
from app.infrastructure.github_client import ext_for, list_user_repos, upload_solution_files
from app.schemas.github import RepoOut, UploadRequest, UploadResponse, UploadedFile

router = APIRouter(prefix="/github", tags=["github"])


@router.get("/repos", response_model=list[RepoOut])
def get_repos(current_user: User = Depends(get_current_user)):
    token = decrypt_token(current_user.encrypted_github_token)
    try:
        return list_user_repos(token)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"Failed to list GitHub repos: {exc}") from exc


@router.post("/upload", response_model=UploadResponse)
def upload(
    payload: UploadRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    token = decrypt_token(current_user.encrypted_github_token)
    folder = payload.folder_path or payload.problem_slug

    try:
        uploaded = upload_solution_files(
            github_token=token,
            repo_full_name=payload.repo_full_name,
            folder_path=folder,
            original_code=payload.user_code,
            original_ext=ext_for(payload.user_code_language),
            optimized_code=payload.result.optimized_code,
            optimized_ext=ext_for(payload.result.optimized_code_language),
            interview_guide_markdown=payload.result.interview_guide_markdown,
            commit_message_prefix=f"Add LeetCode solution: {payload.problem_title}",
        )
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"GitHub upload failed: {exc}") from exc

    # Record history (best-effort; ignore duplicate-key races).
    existing = (
        db.query(SolvedProblem)
        .filter(
            SolvedProblem.user_id == current_user.id,
            SolvedProblem.leetcode_slug == payload.problem_slug,
            SolvedProblem.repo_full_name == payload.repo_full_name,
        )
        .one_or_none()
    )
    if existing is None:
        db.add(
            SolvedProblem(
                user_id=current_user.id,
                leetcode_slug=payload.problem_slug,
                title=payload.problem_title,
                repo_full_name=payload.repo_full_name,
                base_path=folder,
            )
        )
        db.commit()

    return UploadResponse(
        repo_full_name=payload.repo_full_name,
        files=[UploadedFile(path=f.path, html_url=f.html_url) for f in uploaded],
    )
