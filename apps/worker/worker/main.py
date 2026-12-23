"""Start the worker process: connect to Temporal and serve the `recovery` task queue.

    python -m worker.main     (from apps/worker, with the repository root on PYTHONPATH)
"""

import asyncio
import logging

from prometheus_client import start_http_server
from temporalio.client import Client
from temporalio.worker import Worker

from worker import settings
from worker.activities import ALL as ACTIVITIES
from worker.workflow import RecoveryCaseWorkflow


async def main() -> None:
    logging.basicConfig(level=logging.INFO)
    start_http_server(settings.METRICS_PORT)  # Prometheus scrapes this
    client = await Client.connect(settings.TEMPORAL_ADDRESS)
    worker = Worker(client, task_queue=settings.TASK_QUEUE,
                    workflows=[RecoveryCaseWorkflow], activities=ACTIVITIES)
    logging.info("worker started on task queue %s", settings.TASK_QUEUE)
    await worker.run()


if __name__ == "__main__":
    asyncio.run(main())
