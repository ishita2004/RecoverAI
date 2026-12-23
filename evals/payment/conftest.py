import sys
from pathlib import Path

# `agents` from packages/, and the shared sample records from evals/negotiation.
ROOT = Path(__file__).resolve().parents[2]
for path in (ROOT / "packages", ROOT / "evals" / "negotiation"):
    if str(path) not in sys.path:
        sys.path.insert(0, str(path))
