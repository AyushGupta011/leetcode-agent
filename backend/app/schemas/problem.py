from typing import Literal, Optional

from pydantic import BaseModel, Field

ExplanationLanguage = Literal["english", "hindi", "hinglish"]


class ProblemInput(BaseModel):
    """What the Chrome extension scrapes off the LeetCode page and sends to the backend."""

    slug: str = Field(..., description="e.g. 'two-sum'")
    title: str
    difficulty: Optional[str] = None
    tags: list[str] = Field(default_factory=list)
    description: str = Field(..., description="Full problem statement, scraped as plain text/markdown")
    examples: Optional[str] = None
    constraints: Optional[str] = None

    user_code: str = Field(..., description="The user's own submitted/written code, as-is")
    user_code_language: str = Field(..., description="Language the user actually coded in, e.g. 'python', 'cpp'")

    explanation_language: ExplanationLanguage = Field(
        default="english", description="Language the interview guide should be written in"
    )


class SolveResult(BaseModel):
    analysis_summary: str
    optimized_code: str
    optimized_code_language: str
    interview_guide_markdown: str


class SolveResponse(BaseModel):
    problem_slug: str
    result: SolveResult
