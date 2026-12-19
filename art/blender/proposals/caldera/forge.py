"""Build this proposal's four-stage forging study in a fresh Blender process."""

import sys
from pathlib import Path

folder = Path(__file__).resolve().parent
sys.path.insert(0, str(folder.parent / "_shared"))
from foundry import build

build(folder)
