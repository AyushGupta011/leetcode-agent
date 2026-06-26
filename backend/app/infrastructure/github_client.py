from __future__ import annotations

from github import Github, GithubException
from github.Repository import Repository

from app.schemas.github import RepoOut, UploadedFile

# Maps a coding language string (lowercased, as reported by the extension / user)
# to a file extension for original.<ext> / optimized.<ext>
LANGUAGE_EXTENSIONS: dict[str, str] = {
    "python": "py", "python3": "py",
    "javascript": "js", "typescript": "ts",
    "java": "java", "c++": "cpp", "cpp": "cpp", "c": "c",
    "c#": "cs", "csharp": "cs",
    "go": "go", "golang": "go",
    "rust": "rs", "kotlin": "kt", "swift": "swift",
    "ruby": "rb", "php": "php", "scala": "scala",
}


def ext_for(language: str) -> str:
    return LANGUAGE_EXTENSIONS.get(language.strip().lower(), "txt")


def list_user_repos(github_token: str) -> list[RepoOut]:
    gh = Github(github_token)
    user = gh.get_user()
    repos: list[RepoOut] = []
    for repo in user.get_repos(sort="updated", direction="desc"):
        # Only repos the user can actually push to.
        if repo.permissions and repo.permissions.push:
            repos.append(
                RepoOut(
                    full_name=repo.full_name,
                    name=repo.name,
                    private=repo.private,
                    default_branch=repo.default_branch,
                )
            )
    return repos


def _put_file(repo: Repository, path: str, content: str, message: str) -> UploadedFile:
    try:
        existing = repo.get_contents(path)
        result = repo.update_file(path, message, content, existing.sha)
    except GithubException as exc:
        if exc.status == 404:
            result = repo.create_file(path, message, content)
        else:
            raise
    commit_content = result["content"]
    return UploadedFile(path=commit_content.path, html_url=commit_content.html_url)


def upload_solution_files(
    github_token: str,
    repo_full_name: str,
    folder_path: str,
    original_code: str,
    original_ext: str,
    optimized_code: str,
    optimized_ext: str,
    interview_guide_markdown: str,
    commit_message_prefix: str,
) -> list[UploadedFile]:
    """Creates/updates original.<ext>, optimized.<ext>, and INTERVIEW_GUIDE.md
    under <folder_path> in the given repo. Returns the resulting file info."""
    gh = Github(github_token)
    repo = gh.get_repo(repo_full_name)

    folder = folder_path.strip("/")
    files_to_write = [
        (f"{folder}/original.{original_ext}", original_code, "original submitted solution"),
        (f"{folder}/optimized.{optimized_ext}", optimized_code, "optimized interview-ready solution"),
        (f"{folder}/INTERVIEW_GUIDE.md", interview_guide_markdown, "interview guide"),
    ]

    uploaded: list[UploadedFile] = []
    for path, content, label in files_to_write:
        message = f"{commit_message_prefix}: {label}"
        uploaded.append(_put_file(repo, path, content, message))
    return uploaded
