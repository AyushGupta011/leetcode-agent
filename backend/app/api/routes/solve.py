from fastapi import APIRouter, HTTPException

from app.agents.crew import run_solve_pipeline
from app.schemas.problem import ProblemInput, SolveResponse

router = APIRouter(tags=["solve"])


@router.post("/solve", response_model=SolveResponse)
def solve(problem: ProblemInput):
    """Runs the Analyzer -> Optimizer -> InterviewCoach crew on the given problem
    + the user's own code, and returns the optimized solution + interview guide.
    This endpoint does not require auth - it doesn't touch GitHub or the DB."""
    try:
        result = run_solve_pipeline(problem)
    except RuntimeError as exc:
        # e.g. missing GROQ_API_KEY
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001 - surface LLM/network errors to the client
        raise HTTPException(status_code=502, detail=f"Agent pipeline failed: {exc}") from exc

    return SolveResponse(problem_slug=problem.slug, result=result)
