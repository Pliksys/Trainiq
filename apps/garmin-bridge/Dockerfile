# Puente de Garmin de Trainiq (sidecar del pod). Mismo patrón que el backend de MapRide.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app
COPY pyproject.toml ./
COPY garmin_bridge ./garmin_bridge
RUN pip install . \
 && useradd --uid 1000 --create-home app

USER 1000
EXPOSE 8081
CMD ["python", "-m", "garmin_bridge"]
