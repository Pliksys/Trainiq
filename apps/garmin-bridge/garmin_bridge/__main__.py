import os

import uvicorn

from .app import create_app

# Solo en localhost: es un sidecar del pod de Trainiq, no un servicio de red.
uvicorn.run(create_app(), host=os.getenv("BRIDGE_HOST", "127.0.0.1"), port=int(os.getenv("BRIDGE_PORT", "8081")), log_level="info")
