import sys
from pathlib import Path

# Make `agents` and `documents` importable the same way as C1's tests (packages/ on the path).
PACKAGES = Path(__file__).resolve().parents[2] / "packages"
if str(PACKAGES) not in sys.path:
    sys.path.insert(0, str(PACKAGES))
