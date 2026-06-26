# LeetCode Interview Agent

Capture your own LeetCode submission → an AI agent crew analyzes it, rewrites
an optimized interview-ready version, and writes a personal "how to solve
this live in an interview" guide in your preferred language (English /
Hindi / Hinglish) → both versions get pushed to a GitHub repo you pick.

```
LeetCode page (your code)
        │  Chrome extension scrapes problem + your code
        ▼
FastAPI backend  ──►  CrewAI crew (Groq/Llama 3.3 70B)
        │                 Analyzer → Optimizer → InterviewCoach
        │
        ▼
GitHub repo/<problem-slug>/
    original.<ext>          ← your submitted code, untouched
    optimized.<ext>         ← agent's interview-ready rewrite
    INTERVIEW_GUIDE.md      ← clarifying Qs, narration, follow-ups, complexity
```

## Project structure

```
backend/      FastAPI + CrewAI service (see backend/README.md)
extension/    Chrome MV3 extension (see extension/README.md)
```

## Quickstart

1. **Backend**: `cd backend`, follow `backend/README.md` (venv, `.env`, `uvicorn`)
2. **Extension**: load `extension/` unpacked in `chrome://extensions`, follow
   `extension/README.md` for the GitHub OAuth App setup
3. Open a LeetCode problem, write/submit code, open the extension, go

## What's genuinely "agentic" here vs. plain API calls

The 3-agent crew (`backend/app/agents/crew.py`) is a real sequential CrewAI
pipeline, not a single prompt:
- **Analyzer** identifies the pattern and the weaknesses in *your* code
- **Optimizer** rewrites the solution using the Analyzer's findings as context
- **InterviewCoach** writes the interview guide using both prior agents' output as context

GitHub upload is intentionally **not** an agent step — it's a deterministic
API call (`backend/app/infrastructure/github_client.py`), kept separate from
the non-deterministic LLM reasoning. That separation is itself a deliberate
design choice worth mentioning if this comes up in an interview about the project.

## Known limitations (be upfront about these)

- LeetCode's DOM is obfuscated and changes often — scraping has fallbacks but
  isn't bulletproof; the popup always lets you manually fix captured fields.
- Groq's free tier has rate limits; heavy usage will need a paid tier or a
  fallback LLM.
- `DATABASE_URL` defaults to SQLite for easy local running; switch to Postgres
  (`+psycopg2`) for anything beyond solo/local use.
