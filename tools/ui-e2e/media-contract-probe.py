import hashlib
import importlib.metadata
import json
from pathlib import Path, PurePosixPath
import sys


config = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
root = Path(config["package_root"])
assert config["version"] == 1 and config["package_version"] == "0.3.0"
assert Path(config["python_executable"]).resolve() == Path(sys.executable).resolve()
assert config["files"]
for item in config["files"]:
    relative = PurePosixPath(item["path"])
    assert not relative.is_absolute() and all(part not in ("", ".", "..") for part in relative.parts)
    file = root.joinpath(*relative.parts)
    with file.open("rb") as stream:
        assert hashlib.file_digest(stream, "sha256").hexdigest() == item["sha256"]

sys.path.insert(0, str(root))
assert importlib.metadata.version("voxscript-contract") == "0.3.0"
from voxscript_contract.media_project import validate_media_project

assert callable(validate_media_project)
Path(sys.argv[2]).write_text(
    json.dumps({"contract_version": "0.3.0", "files": len(config["files"]), "model_inference": False}),
    encoding="utf-8",
)
