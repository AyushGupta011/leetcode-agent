"""
Three-agent crew that turns (problem + user's own code) into:
  1. an analysis of what's wrong/suboptimal in the user's approach
  2. an optimized, interview-clean solution in the user's preferred code language
  3. an interview guide (clarifying questions, narration, follow-ups, complexity)
     written in the user's preferred explanation language (English/Hindi/Hinglish).
"""
from __future__ import annotations

import os

# Disable CrewAI and LiteLLM telemetry to prevent crashes on restricted networks
os.environ['CREWAI_DISABLE_TELEMETRY'] = 'true'
os.environ['DISABLE_CREWAI_TELEMETRY'] = 'true'
os.environ['OTEL_SDK_DISABLED'] = 'true'

import json
import re

import litellm

_original_completion = litellm.completion
_original_acompletion = litellm.acompletion

def _patched_completion(*args, **kwargs):
    if "messages" in kwargs:
        for msg in kwargs["messages"]:
            msg.pop("cache_breakpoint", None)
    return _original_completion(*args, **kwargs)

async def _patched_acompletion(*args, **kwargs):
    if "messages" in kwargs:
        for msg in kwargs["messages"]:
            msg.pop("cache_breakpoint", None)
    return await _original_acompletion(*args, **kwargs)

litellm.completion = _patched_completion
litellm.acompletion = _patched_acompletion

from crewai import Agent, Crew, LLM, Process, Task

from app.core.config import settings
from app.schemas.problem import ProblemInput, SolveResult

EXPLANATION_LANGUAGE_INSTRUCTIONS = {
    "english": "Write the entire guide in clear, professional English.",
    "hindi": "Write the entire guide in Hindi (Devanagari script). Keep code, variable names, "
             "and core CS/technical terms (e.g. 'array', 'time complexity', 'pointer') in English.",
    "hinglish": "Write the entire guide in Hinglish (Hindi+English mixed, written in Roman/English "
                "script, like how Indian engineers talk casually). Keep code and technical terms "
                "in English. Keep the tone friendly and conversational, like a senior engineer "
                "mentoring a junior before an interview.",
}


def _get_llm() -> LLM:
    if not settings.GROQ_API_KEY:
        raise RuntimeError("GROQ_API_KEY is not set in the environment (.env file).")
    return LLM(
        model=settings.GROQ_MODEL,  # e.g. "groq/llama-3.3-70b-versatile"
        api_key=settings.GROQ_API_KEY,
        temperature=0.3,
    )


def _build_crew(problem: ProblemInput) -> Crew:
    llm = _get_llm()
    lang_instruction = EXPLANATION_LANGUAGE_INSTRUCTIONS[problem.explanation_language]

    analyzer = Agent(
        role="Senior Algorithm Analyzer",
        goal="Identify the algorithmic pattern of a LeetCode problem and find the weaknesses "
             "in a candidate's own submitted solution.",
        backstory="You are a staff engineer who has conducted hundreds of coding interviews at "
                  "FAANG-style companies. You quickly spot the pattern behind a problem (two "
                  "pointers, sliding window, DP, graph traversal, etc.) and can pinpoint exactly "
                  "where a candidate's code is inefficient or fragile.",
        llm=llm,
        verbose=False,
        allow_delegation=False,
    )

    optimizer = Agent(
        role="Interview-Ready Code Optimizer",
        goal="Rewrite the candidate's solution into a clean, optimal, interview-grade "
             f"implementation in {problem.user_code_language}.",
        backstory="You write production-quality, idiomatic code that a senior interviewer would "
                  "approve of on a whiteboard: correct, optimal time/space complexity, clear "
                  "variable names, minimal but meaningful comments. You never change the "
                  "programming language unless asked.",
        llm=llm,
        verbose=False,
        allow_delegation=False,
    )

    coach = Agent(
        role="Technical Interview Coach",
        goal="Teach the candidate exactly how to talk through and solve this problem live in an "
             "interview, in the candidate's preferred language for explanation.",
        backstory="You coach engineers for interviews at top tech companies. You know what "
                  "interviewers actually listen for: clarifying questions, incremental "
                  "brute-force-to-optimal reasoning, and confident complexity analysis.",
        llm=llm,
        verbose=False,
        allow_delegation=False,
    )

    analyze_task = Task(
        description=(
            "Problem title: {title}\n"
            "Difficulty: {difficulty}\n"
            "Tags: {tags}\n\n"
            "Problem statement:\n{description}\n\n"
            "Examples / constraints:\n{examples_and_constraints}\n\n"
            "Candidate's own submitted code ({user_code_language}):\n"
            "```\n{user_code}\n```\n\n"
            "Identify: (1) the core algorithmic pattern, (2) the optimal time/space complexity "
            "achievable, (3) concrete weaknesses or risks in the candidate's code "
            "(inefficiency, wrong data structure, missed edge cases, brittle logic). "
            "Be specific and concise. Do NOT write the optimized code here, only the analysis."
        ),
        expected_output="A concise analysis (150-250 words) covering: pattern identified, "
                         "optimal complexity, and specific issues found in the candidate's code.",
        agent=analyzer,
    )

    optimize_task = Task(
        description=(
            "Using the analysis above, write an optimized, interview-ready solution in "
            f"{problem.user_code_language} for this problem:\n{{description}}\n\n"
            "Requirements:\n"
            "- Achieve the best known time/space complexity for this problem.\n"
            "- Idiomatic, clean, readable code with short meaningful comments.\n"
            f"- MUST be written in {problem.user_code_language}.\n"
            "- Output ONLY the code, inside a single fenced code block. No prose before or after."
        ),
        expected_output=f"A single fenced code block containing the optimized {problem.user_code_language} solution.",
        agent=optimizer,
        context=[analyze_task],
    )

    coach_task = Task(
        description=(
            "Using the analysis and the optimized solution above, write an INTERVIEW_GUIDE in "
            "Markdown for the candidate, for this problem: {title}.\n\n"
            f"{lang_instruction}\n\n"
            "The guide MUST include these sections, in this order:\n"
            "1. **Clarifying Questions to Ask** — 2-4 questions an interviewer would expect.\n"
            "2. **Brute Force First** — briefly mention the naive approach and why you'd say it "
            "out loud before optimizing, even if you don't fully code it.\n"
            "3. **The Optimal Approach, Explained** — walk through WHY the optimized solution "
            "works, step by step, as if speaking out loud in the interview.\n"
            "4. **Complexity, Stated Out Loud** — exact time/space complexity, phrased the way "
            "you'd say it to an interviewer.\n"
            "5. **Likely Follow-up Questions** — 2-3 realistic follow-ups (e.g. different "
            "constraints, scaling, duplicates) with short answers.\n\n"
            "Keep code snippets (if any) in English regardless of explanation language."
        ),
        expected_output="A complete Markdown document with the 5 sections above, written in the "
                        "requested explanation language.",
        agent=coach,
        context=[analyze_task, optimize_task],
    )

    return Crew(
        agents=[analyzer, optimizer, coach],
        tasks=[analyze_task, optimize_task, coach_task],
        process=Process.sequential,
        verbose=False,
    )


_CODE_BLOCK_RE = re.compile(r"```(?:[a-zA-Z0-9+_-]*)\n(.*?)```", re.DOTALL)


def _extract_code(raw_output: str) -> str:
    """Pull code out of the optimizer's fenced code block. Falls back to raw text
    if the model didn't fence it (LLMs occasionally forget)."""
    match = _CODE_BLOCK_RE.search(raw_output)
    if match:
        return match.group(1).strip()
    return raw_output.strip()


def run_solve_pipeline(problem: ProblemInput) -> SolveResult:
    """Synchronous entrypoint. Kicks off the 3-agent crew and returns structured output.
    Raises RuntimeError if GROQ_API_KEY is missing; propagates any LLM/network errors."""
    crew = _build_crew(problem)

    inputs = {
        "title": problem.title,
        "difficulty": problem.difficulty or "Unknown",
        "tags": ", ".join(problem.tags) if problem.tags else "none provided",
        "description": problem.description,
        "examples_and_constraints": "\n".join(
            filter(None, [problem.examples, problem.constraints])
        ) or "Not provided",
        "user_code_language": problem.user_code_language,
        "user_code": problem.user_code,
    }

    crew_output = crew.kickoff(inputs=inputs)

    # crew.kickoff() returns a CrewOutput; .tasks_output preserves per-task results in order.
    task_outputs = crew_output.tasks_output
    analysis_raw = str(task_outputs[0].raw)
    optimized_raw = str(task_outputs[1].raw)
    guide_raw = str(task_outputs[2].raw)

    return SolveResult(
        analysis_summary=analysis_raw.strip(),
        optimized_code=_extract_code(optimized_raw),
        optimized_code_language=problem.user_code_language,
        interview_guide_markdown=guide_raw.strip(),
    )
