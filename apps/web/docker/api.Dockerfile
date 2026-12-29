# One image for the API and all small services. docker-compose.yml says which program each container runs.
# Build from the repository root: docker build -f apps/web/docker/api.Dockerfile .
FROM python:3.14-slim
# Tesseract reads scans. The font has the rupee sign for the PDF report.
RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY apps/worker/requirements.txt apps/worker/
COPY apps/connectors/requirements.txt apps/connectors/
COPY apps/web/local-api/requirements.txt apps/web/local-api/
# The packages for the tests stay out of the image.
RUN cd apps/web/local-api && grep -vE '^(pytest|jsonschema|referencing)' requirements.txt > run.txt && pip install --no-cache-dir --root-user-action=ignore -r run.txt
COPY packages packages
COPY migrations migrations
COPY apps/worker apps/worker
COPY apps/connectors apps/connectors
COPY apps/web/public apps/web/public
COPY apps/web/src/styles.css apps/web/src/
COPY apps/web/local-api apps/web/local-api
RUN useradd --uid 1000 app && install -d -o app /data
USER app
WORKDIR /app/apps/web/local-api
ENV PYTHONPATH=/app/apps/web/local-api:/app:/app/packages:/app/apps/worker:/app/apps/connectors PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
EXPOSE 8000
HEALTHCHECK --interval=10s --timeout=4s --start-period=60s --start-interval=1s --retries=3 CMD ["python", "-c", "import urllib.request as u; u.urlopen('http://127.0.0.1:8000/health', timeout=3)"]
