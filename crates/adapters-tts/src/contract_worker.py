import hashlib
import importlib.metadata
import json
from pathlib import Path
import sys
import tempfile

sys.path.insert(0, sys.argv[1])
from voxscript_contract.api import load_project, load_voice_manifest
from voxscript_contract.json_codec import canonical_json_v1
try:
    from voxscript_contract.voice_qualification import require_qualified_reference
except ImportError:
    def require_qualified_reference(voice, reference_id, engine_id, emotion_id):
        if not any(reference.reference_id == reference_id
                   and reference.engine_id == engine_id
                   and reference.emotion_id == emotion_id
                   and reference.qualification.status == "qualified"
                   and reference.qualification.report is not None
                   for reference in voice.references):
            raise ValueError("Requested reference is not qualified for this engine and emotion")
try:
    from voxscript_contract.voices import voice_manifest_path
except ImportError:
    def voice_manifest_path(store, voice_id):
        if (store / f"{voice_id}.pvoice").exists():
            raise ValueError("Installed CONTRACT does not support .pvoice; update the pinned runtime")
        return store / voice_id / "voice.json"


def run(request):
    version = importlib.metadata.version("voxscript-contract")
    if version != "0.2.0":
        raise ValueError("CONTRACT 0.2.0 is required")
    source = request.get("source_text")
    if source is not None and (not isinstance(source, str) or not source.strip()):
        raise ValueError("Project source text is empty")
    configuration = {"version": 1, "documents": []}
    cast = {"version": 2, "roles": {"narrator": {"display_name": "Рассказчик", "voice_id": None}}}
    bindings = request.get("bindings", [])
    if len(bindings) > 513:
        raise ValueError("Too many voice assignments")
    seen = set()
    for binding in bindings:
        role = binding["role_id"]
        if role in seen:
            raise ValueError("Duplicate voice role")
        seen.add(role)
        voice_id = binding["voice_id"]
        if not voice_id or any(c not in "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-" for c in voice_id):
            raise ValueError("Invalid voice identity")
        voice = load_voice_manifest(voice_manifest_path(Path(sys.argv[2]), voice_id))
        if voice.voice_id != voice_id:
            raise ValueError("Voice manifest identity differs")
        require_qualified_reference(voice, binding["reference_id"], binding["engine_id"], "neutral")
        cast["roles"][role] = {"display_name": binding["display_name"], "voice_id": voice_id}
    if source is not None:
        configuration["documents"] = [{"document_id": "document-000001", "input": "source.txt"}]
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        (root / "project.json").write_bytes(canonical_json_v1(configuration))
        (root / "cast.json").write_bytes(canonical_json_v1(cast))
        if source is not None:
            (root / "source.txt").write_bytes(source.encode("utf-8"))
        project = load_project(root)
        if len(project.documents) != (1 if source is not None else 0):
            raise ValueError("CONTRACT project coverage differs")
    result = {
        "contract_version": version,
        "project_json": canonical_json_v1(configuration).decode("utf-8"),
        "cast_json": canonical_json_v1(cast).decode("utf-8"),
        "source_text": source,
        "bindings_json": canonical_json_v1(bindings).decode("utf-8"),
    }
    result["sha256"] = hashlib.sha256(canonical_json_v1(result)).hexdigest()
    return result


try:
    request = json.loads(sys.stdin.buffer.read(2_097_153))
    result = run(request)
    print(json.dumps({"request_id": request["request_id"], "project_id": request["project_id"], "result": result}, ensure_ascii=False))
except Exception as error:
    print(str(error), file=sys.stderr)
    raise SystemExit(1)
