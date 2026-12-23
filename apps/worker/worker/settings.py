"""Worker settings, read from the environment. Owner: D.

Values marked NOT AGREED are testing values only; the team has not decided them.
"""

import os

TEMPORAL_ADDRESS = os.environ.get("TEMPORAL_ADDRESS", "localhost:7233")
CONNECTORS_URL = os.environ.get("CONNECTORS_URL", "http://localhost:8001")
TASK_QUEUE = "recovery"                      # Section 11
WORKFLOW_NAME = "RecoveryCaseWorkflow"       # Section 11

# NOT AGREED: how long to wait for a reply before a reminder, and how many reminders.
REPLY_WAIT_DAYS = int(os.environ.get("REPLY_WAIT_DAYS", "14"))
MAX_REMINDERS = int(os.environ.get("MAX_REMINDERS", "2"))

# "stub" uses the stub agents in this folder. List agents in REAL_AGENTS to use
# C's real modules for them instead, e.g. REAL_AGENTS=negotiation,payment
REAL_AGENTS = {a for a in os.environ.get("REAL_AGENTS", "").split(",") if a}

# Prometheus metrics port for the worker process (not in the Section 12 list).
METRICS_PORT = int(os.environ.get("WORKER_METRICS_PORT", "9464"))
