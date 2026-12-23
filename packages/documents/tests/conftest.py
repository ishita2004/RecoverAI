import sys
from pathlib import Path

# Make `documents` and `agents` importable without installing them.
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
