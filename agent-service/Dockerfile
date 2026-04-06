FROM python:3.12-slim

WORKDIR /app

# Install dependencies from pyproject.toml (cached layer)
# Create a minimal package so pip install . works without app code
COPY pyproject.toml .
RUN mkdir -p app && touch app/__init__.py && \
    pip install --no-cache-dir . && \
    rm -rf app

# Copy application code
COPY app/ ./app/

ENV PORT=8080
ENV GOOGLE_GENAI_USE_VERTEXAI=True

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8080"]
