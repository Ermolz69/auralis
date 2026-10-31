import hashlib
import importlib.metadata
import json
from pathlib import Path
import sys

configuration = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
python = Path(configuration["python_executable"])
runtime = python.parent.parent.parent if python.parent.name.lower() == "scripts" and python.parent.parent.name.lower() == "venv" else python.parent.parent
sys.path.insert(0, configuration["package_root"])
sys.path.insert(1, str(runtime / "venv/Lib/site-packages"))
from voxscript_contract.api import load_voice_manifest
from voxscript_contract.speech_plan import speech_plan_digest, validate_speech_plan


def digest(file):
    with Path(file).open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


results = []
selections = json.loads(Path(sys.argv[3]).read_text(encoding="utf-8"))
for selection in selections:
    voice_id = selection["voice_id"]
    engine = selection["engine_id"]
    profile_id = selection["profile_id"]
    reference_id = selection["reference_id"]
    file = Path(configuration["voice_store"]) / voice_id / "voice.json"
    original = file.read_bytes()
    voice = load_voice_manifest(file)
    reference = next(item for item in voice.references
                     if item.engine_id == engine and item.reference_id == reference_id
                     and item.emotion_id == "neutral")
    if reference.qualification.status != "qualified":
        raise ValueError("Installed CONTRACT requires a qualified neutral reference")
    text = "Техническая проверка контракта без синтеза."
    profile = Path(configuration["profile_root"]) / f"{profile_id}.json"
    profile_data = json.loads(profile.read_text(encoding="utf-8"))
    if profile_data["engine"] != engine:
        raise ValueError("Selected profile engine differs")
    plan = {
        "version": 1, "plan_id": "component-probe", "project_id": "component-probe",
        "mode": "continuous", "source": {"source_sha256": hashlib.sha256(text.encode()).hexdigest(),
            "text_revision": "probe-1", "reviewed_text": text},
        "review": {"decision_id": "probe-review", "status": "approved",
                   "technical_reference_permission": "probe-permission"},
        "profile": {"profile_id": profile_id, "profile_sha256": digest(profile),
            "engine_id": engine, "model_revision": profile_data["model_revision"]},
        "cast": [{"role_id": "narrator", "voice_id": voice_id, "manifest_sha256": digest(file)}],
        "utterances": [{"utterance_id": "one", "cue_id": None, "text_range": {"start": 0, "end": len(text)},
            "text": text, "role_id": "narrator", "reference_id": reference.reference_id, "emotion_id": "neutral",
            "start_ms": None, "end_ms": None, "speed": 1.0, "volume": 1.0, "seed_key": "probe-1"}],
    }
    plan["plan_digest"] = speech_plan_digest(plan)
    validated = validate_speech_plan(plan, voice_store=Path(configuration["voice_store"]))
    assert len(validated.utterances) == 1
    assert file.read_bytes() == original
    results.append({"voice_id": voice_id, "engine_id": engine, "reference_id": reference.reference_id,
                    "qualification": reference.qualification.status, "plan_digest": validated.plan_digest,
                    "technical_permission_schema": True})

result = {"contract_version": importlib.metadata.version("voxscript-contract"),
          "tts_version": importlib.metadata.version("puza-tts"), "checks": results,
          "models_loaded": False, "voices_modified": False,
          "scope": "Installed component validation only; no application UI, inference or quality acceptance"}
Path(sys.argv[2]).write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
