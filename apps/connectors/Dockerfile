# Build from the repository root: docker build -f apps/connectors/Dockerfile .
FROM python:3.12-slim
WORKDIR /app
COPY apps/connectors/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt
COPY packages/rules /app/packages/rules
COPY apps/connectors /app/apps/connectors
ENV PYTHONPATH=/app:/app/apps/connectors PYTHONUNBUFFERED=1
EXPOSE 8001
CMD ["uvicorn", "connectors.app:app", "--host", "0.0.0.0", "--port", "8001"]
