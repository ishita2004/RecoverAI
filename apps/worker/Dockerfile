# Build from the repository root: docker build -f apps/worker/Dockerfile .
FROM python:3.12-slim
# Tesseract reads scanned documents (C1's change request 5).
RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY apps/worker/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt
COPY packages /app/packages
COPY apps/worker /app/apps/worker
# packages/ on the path: agents import as `agents` and `documents`; rules as `packages.rules`.
ENV PYTHONPATH=/app:/app/packages:/app/apps/worker PYTHONUNBUFFERED=1
CMD ["python", "-m", "worker.main"]
