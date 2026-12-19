# Remino server for cloud hosting (Render, Railway, Fly.io, Google Cloud Run).
FROM python:3.12-slim

# Tesseract: the offline reader used when the AI key is missing or fails.
RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-tam \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt requirements-offline.txt ./
RUN pip install --no-cache-dir -r requirements.txt -r requirements-offline.txt
COPY app ./app

# The host gives the port in $PORT (Render: 10000). Locally: 8000.
ENV PORT=8000
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT}"]
