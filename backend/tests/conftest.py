import os
import sys
import tempfile
from pathlib import Path

# Lets `pytest backend/tests` work from the project root as well as from backend/.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

# Tests use a throwaway database and secret, never the real backend/data folder.
_tmp = tempfile.mkdtemp(prefix="fairmile-test-")
os.environ["FAIRMILE_DATA"] = _tmp
os.environ["FAIRMILE_DB"] = str(Path(_tmp) / "test.db")
os.environ["FAIRMILE_SEED"] = str(Path(_tmp) / "no-seed.json")
