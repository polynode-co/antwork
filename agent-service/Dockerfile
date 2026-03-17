FROM python:3.12-slim

WORKDIR /app

# Install dependencies only (not the project itself)
COPY pyproject.toml .
RUN pip install --no-cache-dir $(python3 -c "
import tomllib
with open('pyproject.toml', 'rb') as f:
    deps = tomllib.load(f)['project']['dependencies']
print(' '.join(deps))
")

# Copy application code
COPY app/ ./app/

ENV PORT=8080
ENV GOOGLE_GENAI_USE_VERTEXAI=True

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8080"]
