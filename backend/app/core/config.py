from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    # --- General ---
    APP_NAME: str = "LeetCode Interview Agent"
    ENV: str = "development"

    # --- Database ---
    # Defaults to a local sqlite file so the project runs out of the box.
    # Set DATABASE_URL=postgresql+psycopg2://user:pass@host:5432/dbname for Postgres.
    DATABASE_URL: str = "sqlite:///./leetcode_agent.db"

    # --- Security ---
    JWT_SECRET: str = "change-this-secret-in-prod"
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRE_MINUTES: int = 60 * 24 * 7  # 7 days

    # Fernet key used to encrypt GitHub access tokens at rest.
    # Generate one with: python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
    FERNET_KEY: str = ""

    # --- GitHub OAuth App ---
    GITHUB_CLIENT_ID: str = ""
    GITHUB_CLIENT_SECRET: str = ""

    # --- Groq (LLM) ---
    GROQ_API_KEY: str = ""
    GROQ_MODEL: str = "groq/llama-3.3-70b-versatile"

    # --- CORS ---
    # Chrome extensions call the API from "chrome-extension://<id>" origins.
    ALLOWED_ORIGINS: str = "*"


settings = Settings()
