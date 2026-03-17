FROM python:3.12-slim

WORKDIR /app

# Copy dependency spec and install dependencies only
COPY pyproject.toml .
RUN pip install --no-cache-dir \
    "google-adk>=1.5.0" \
    "fastapi>=0.115.0" \
    "uvicorn[standard]>=0.34.0" \
    "firebase-admin>=6.6.0" \
    "google-cloud-aiplatform>=1.80.0" \
    "sse-starlette>=2.2.0" \
    "pydantic>=2.10.0" \
    "cachetools>=5.5.0" \
    "httpx>=0.28.0"

# Copy application code
COPY app/ ./app/

ENV PORT=8080
ENV GOOGLE_GENAI_USE_VERTEXAI=True

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8080"]
