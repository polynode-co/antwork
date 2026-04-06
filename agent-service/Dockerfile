FROM python:3.12-slim

WORKDIR /app

# Install Python dependencies from pyproject.toml (cached layer)
COPY pyproject.toml .
RUN mkdir -p app && touch app/__init__.py && \
    pip install --no-cache-dir . && \
    rm -rf app

# Install Node.js for building MCP App UIs
RUN apt-get update && apt-get install -y --no-install-recommends nodejs npm && \
    rm -rf /var/lib/apt/lists/*

# Build MCP App: calendar (cached on package.json changes)
COPY app/mcp/apps/calendar/package.json /tmp/calendar/
RUN cd /tmp/calendar && npm install
COPY app/mcp/apps/calendar/ /tmp/calendar/
RUN cd /tmp/calendar && npm run build

# Copy application code
COPY app/ ./app/

# Copy built MCP App artifacts into the final image
RUN mkdir -p app/mcp/apps/calendar/dist && \
    cp /tmp/calendar/dist/mcp-app.html app/mcp/apps/calendar/dist/mcp-app.html

# Cleanup build tools
RUN rm -rf /tmp/calendar && apt-get purge -y nodejs npm && apt-get autoremove -y

ENV PORT=8080
ENV GOOGLE_GENAI_USE_VERTEXAI=True

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8080"]
