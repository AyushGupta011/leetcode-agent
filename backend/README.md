# Backend — LeetCode Interview Agent

FastAPI service that:
1. Runs a 3-agent CrewAI pipeline (Analyzer → Optimizer → InterviewCoach) over Groq's
   `llama-3.3-70b-versatile` to turn a LeetCode problem + your own code into an
   optimized, interview-ready solution and a personal interview guide.
2. Handles GitHub OAuth (for the extension) and uploads `original.<ext>`,
   `optimized.<ext>`, and `INTERVIEW_GUIDE.md` to a repo you choose.

## 1. Setup

```bash
cd backend
python3 -m venv venv
source venv/bin/activate        # Windows: venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env
```

## 2. Fill in `.env`

| Variable | How to get it |
|---|---|
| `GROQ_API_KEY` | Free key at https://console.groq.com/keys |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | Create an OAuth App at https://github.com/settings/developers. Callback URL must be `https://<your-extension-id>.chromiumapp.org/` — see extension/README.md for how to get the extension ID. |
| `FERNET_KEY` | Run: `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"` |
| `JWT_SECRET` | Any long random string |
| `DATABASE_URL` | Default sqlite works for local dev. Use Postgres in production (add `psycopg2-binary` to requirements.txt). |

## 3. Run

```bash
uvicorn app.main:app --reload --port 8000
```

Visit http://localhost:8000/docs for interactive Swagger docs — you can test
`/solve` directly from there once `GROQ_API_KEY` is set, without the extension.

## API summary

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/health` | none | liveness check |
| GET | `/auth/github/client-id` | none | extension fetches the OAuth client id |
| POST | `/auth/github/exchange` | none | exchanges OAuth `code` for our JWT |
| POST | `/solve` | none | runs the 3-agent crew, returns optimized code + guide |
| GET | `/github/repos` | Bearer JWT | lists repos you can push to |
| POST | `/github/upload` | Bearer JWT | commits the 3 files to the chosen repo |

## Architecture notes

- `app/agents/crew.py` — the only place that talks to the LLM. Pure function:
  `ProblemInput -> SolveResult`. No DB/GitHub side effects.
- `app/infrastructure/github_client.py` — the only place that talks to GitHub's
  REST API for repo listing/file upload. Deterministic, no LLM involved.
- `app/api/routes/*` — thin controllers wiring the above together with
  request/response validation (Pydantic schemas in `app/schemas/`).
- GitHub access tokens are encrypted at rest with Fernet (`app/core/security.py`)
  before being stored in the `users` table — never stored in plaintext.

## Tested behavior

This backend was verified end-to-end in this environment (with the GitHub/HTTP
calls mocked, since there's no live Groq/GitHub credential in the sandbox):
- App boots, all 6 routes register correctly (`/health`, `/auth/github/*`, `/solve`, `/github/*`)
- JWT issuance/verification round-trips correctly
- GitHub token Fernet encryption/decryption round-trips correctly
- `/solve` returns a clean 500 with a clear message when `GROQ_API_KEY` is missing
  (instead of crashing) — same for any LLM/network error during the crew run
- `/github/repos` and `/github/upload` correctly reject requests with no/invalid JWT (401)
- Full OAuth exchange → JWT → repo listing → 3-file upload → history-row-in-DB
  flow was run against mocked GitHub responses and passed
- The optimizer's code-block extraction regex was unit-tested against fenced
  and unfenced LLM output

You still need to plug in a real `GROQ_API_KEY` and GitHub OAuth app to use it
for real — that part can't be tested without your own credentials.
