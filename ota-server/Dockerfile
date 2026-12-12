FROM python:3.13-slim

WORKDIR /srv/rltv-ota
RUN apt-get update && apt-get install -y --no-install-recommends openssl curl && rm -rf /var/lib/apt/lists/*
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app
COPY cli ./cli
RUN useradd --system --home-dir /data --shell /usr/sbin/nologin rltvota \
    && mkdir -p /data/releases \
    && chown -R rltvota:rltvota /data /srv/rltv-ota \
    && ln -sf /srv/rltv-ota/cli/rltv_ota_cli.py /usr/local/bin/rltv-ota

USER rltvota
ENV RLTV_OTA_DATA_DIR=/data
ENV RLTV_OTA_PUBLIC_URL=https://rltvota.rishabhslab.in
EXPOSE 8765

HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD curl -sf http://127.0.0.1:8765/api/v1/ota/health || exit 1
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8765", "--proxy-headers", "--forwarded-allow-ips=*"]
