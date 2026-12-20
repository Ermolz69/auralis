"""Model-free checks for Auralis voice installation and review input."""

import tempfile
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from voxscript_contract.inputs import canonical_json, sha256
from voxscript_contract.validation import ContractError
from voxscript_contract.voice_package import read_voice_package, write_voice_package
from voxscript_contract.voices import load_voice_store

from tools.tts.qualification import voice_for_review
from tools.tts.setup_local import install_voices


@pytest.fixture(autouse=True)
def local_temporary_directory(tmp_path, monkeypatch):
    monkeypatch.setattr(tempfile, "tempdir", str(tmp_path))


def make_voice(root: Path, voice_id: str = "sample") -> Path:
    voice = root / voice_id
    (voice / "references").mkdir(parents=True)
    (voice / "reports").mkdir()
    audio = b"RIFF synthetic reference"
    report = b'{"human_reviewed":true}\n'
    (voice / "references/neutral.wav").write_bytes(audio)
    (voice / "reports/review.json").write_bytes(report)
    manifest = {"version": 2, "voice_id": voice_id, "display_name": "Sample",
                "description": "A test voice", "references": [{
                    "reference_id": "voxcpm2-neutral-01", "engine_id": "voxcpm2",
                    "emotion_id": "neutral", "transcript": "A short sample.",
                    "audio": {"path": "references/neutral.wav", "sha256": sha256(audio)},
                    "qualification": {"status": "qualified", "corpus_id": "test",
                                      "corpus_version": "1", "report": {
                                          "path": "reports/review.json", "sha256": sha256(report)}}}]}
    (voice / "voice.json").write_bytes(canonical_json(manifest) + b"\n")
    return voice


def make_legacy_voice(root: Path, voice_id: str) -> None:
    voice = root / voice_id
    voice.mkdir(parents=True)
    (voice / "neutral.wav").write_bytes(b"RIFF synthetic legacy")
    (voice / "voice.json").write_bytes(canonical_json({
        "id": voice_id, "display_name": voice_id.capitalize(),
        "default_emotion": "neutral", "narrator": False,
        "references": {"neutral": {"audio": "neutral.wav", "text": "Short sample."}},
    }) + b"\n")


def test_install_package_preserves_qualification_and_review_bytes(tmp_path):
    source_root = tmp_path / "source"
    source_root.mkdir()
    source = make_voice(tmp_path / "build")
    package = write_voice_package(source, source_root / "sample.pvoice")
    store = tmp_path / "installed"

    install_voices(source_root, store)
    install_voices(source_root, store)
    voices = load_voice_store(store)
    assert len(voices) == 1
    assert voices[0].references[0].qualification.status == "qualified"
    path, raw, reviewed = voice_for_review(store, "sample")
    assert path == store / "sample.pvoice"
    assert raw == read_voice_package(package)["voice.json"]
    assert reviewed.voice_id == "sample"


def test_install_rejects_corrupt_package_and_identity_conflict(tmp_path):
    source_root = tmp_path / "source"
    source_root.mkdir()
    source = make_voice(tmp_path / "build")
    package = write_voice_package(source, source_root / "sample.pvoice")
    package.write_bytes(b"not a voice package")
    store = tmp_path / "installed"
    with pytest.raises(ContractError, match="Cannot read voice package"):
        install_voices(source_root, store)
    assert not list(store.iterdir())

    package.unlink()
    write_voice_package(source, package)
    (source_root / "sample").mkdir()
    with pytest.raises(ValueError, match="both directory and package"):
        install_voices(source_root, store)


def test_legacy_sources_create_four_standalone_unverified_files(tmp_path):
    source_root = tmp_path / "legacy"
    for voice_id in ("ciri", "geralt"):
        make_legacy_voice(source_root, voice_id)
    store = tmp_path / "installed"
    install_voices(source_root, store)
    voices = load_voice_store(store)
    assert len(voices) == 4
    assert all(voice.path.suffix == ".pvoice" for voice in voices)
    assert all(reference.qualification.status == "unverified"
               for voice in voices for reference in voice.references)
    assert {entry.suffix for entry in store.iterdir()} == {".pvoice"}


def test_mixed_library_keeps_packaged_and_legacy_source_voices(tmp_path):
    source_root = tmp_path / "source"
    source_root.mkdir()
    make_legacy_voice(source_root, "ciri")
    packaged = make_voice(tmp_path / "build")
    write_voice_package(packaged, source_root / "sample.pvoice")
    store = tmp_path / "installed"

    install_voices(source_root, store)
    assert {voice.voice_id for voice in load_voice_store(store)} == {
        "sample", "ciri_voxcpm2", "ciri_espeech"
    }


def test_contract_worker_accepts_packaged_qualified_binding_and_rejects_corruption(tmp_path):
    source = make_voice(tmp_path / "build")
    store = tmp_path / "voices"
    store.mkdir()
    package = write_voice_package(source, store / "sample.pvoice")
    worker = Path(__file__).resolve().parents[2] / "crates/adapters-tts/src/contract_worker.py"
    contract_source = Path(__file__).resolve().parents[3] / "CONTRACT/VOXSCRIPT_CONTRACT/src"
    wrapper = (
        "import importlib.metadata, runpy, sys; "
        "worker_path = sys.argv[3]; "
        "original = importlib.metadata.version; "
        "importlib.metadata.version = lambda name: '0.2.0' if name == 'voxscript-contract' else original(name); "
        "sys.argv = ['contract_worker', sys.argv[1], sys.argv[2]]; "
        "runpy.run_path(worker_path, run_name='__main__')"
    )
    request = {"request_id": "test-request", "project_id": "test-project", "source_text": None,
               "bindings": [{"role_id": "narrator", "display_name": "Narrator",
                             "voice_id": "sample", "reference_id": "voxcpm2-neutral-01",
                             "engine_id": "voxcpm2"}]}
    command = [sys.executable, "-I", "-X", "utf8", "-c", wrapper,
               str(contract_source), str(store), str(worker)]
    environment = dict(os.environ, TEMP=str(tmp_path), TMP=str(tmp_path))
    completed = subprocess.run(command, input=json.dumps(request), text=True,
                               capture_output=True, env=environment)
    assert completed.returncode == 0, completed.stderr
    assert json.loads(completed.stdout)["result"]["contract_version"] == "0.2.0"

    package.write_bytes(b"corrupt")
    rejected = subprocess.run(command, input=json.dumps(request), text=True,
                              capture_output=True, env=environment)
    assert rejected.returncode != 0
