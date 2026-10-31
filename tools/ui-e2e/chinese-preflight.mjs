import fsp from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { root, storage, json, hash, owned, validateSpec, idPattern } from './core.mjs';
import { candidateIdentity } from './session.mjs';
import { requireQuiescent } from './processes.mjs';
import { validateSeedPath } from './seed.mjs';
import { portableRuntimeRoot } from './relocate.mjs';

const sourceUrl = 'https://www.youtube.com/watch?v=HRaa8kb1EhE';
const subtitleHash = '868dc24073183cfd9e5f41ded3eb0cca34b6faad53e008a8b50ddb6f79c49735';
const execute = promisify(execFile);

async function exists(file) {
  return fsp.lstat(file).then(
    () => true,
    (error) => {
      if (error.code === 'ENOENT') return false;
      throw error;
    },
  );
}

export async function inspectChineseCase(spec, options = {}) {
  const base = options.root ?? root;
  const cache = options.storage ?? storage;
  const checks = [];
  let seedPython;
  let contractWheel;
  let mediaContractWheel;
  const add = (id, status, detail) => checks.push({ id, status, detail });
  try {
    validateSpec(spec);
    if (spec.case_scope !== 'full-source' || spec.expected_cue_count !== 4004)
      throw new Error('This preflight requires the complete 4004-cue case');
    if (spec.source_url !== sourceUrl || spec.source_subtitle_sha256 !== subtitleHash)
      throw new Error('The Chinese source or manual SRT hash differs');
    add('chinese-source', 'passed', {
      url: sourceUrl,
      track: spec.track,
      cues: 4004,
      subtitle_sha256: subtitleHash,
    });
  } catch (error) {
    add('chinese-source', 'blocked', error.message);
  }
  add(
    'inference-policy',
    spec.allow_inference === true ? 'passed' : 'blocked',
    spec.allow_inference === true
      ? 'Frozen real execution is enabled'
      : 'Draft forbids model execution; freeze and review exact inputs before enabling it',
  );
  try {
    validateSpec({ ...spec, allow_inference: true });
    add('full-case-freeze', 'passed', 'All required real-case fields are pinned');
  } catch (error) {
    add('full-case-freeze', 'blocked', error.message);
  }
  try {
    const minimum = 64 * 1024 ** 3;
    const requested = spec.resource_budget?.min_free_disk_bytes;
    const required = Number.isSafeInteger(requested) ? Math.max(minimum, requested) : minimum;
    const stats = await (options.statfs ?? fsp.statfs)(base);
    const available = stats.bavail * stats.bsize;
    add('disk-reserve', available >= required ? 'passed' : 'blocked', {
      available_bytes: available,
      required_bytes: required,
    });
  } catch (error) {
    add('disk-reserve', 'blocked', error.message);
  }

  const validId = idPattern.test(spec.case_id ?? '');
  const usedCase = validId && (await exists(path.join(cache, 'cases', `${spec.case_id}.json`)));
  add(
    'case-identity',
    !validId || usedCase ? 'blocked' : 'passed',
    !validId
      ? 'Invalid case ID'
      : usedCase
        ? 'This case ID was already consumed; freeze a new ID'
        : 'Unused case ID',
  );
  const lock = path.join(cache, 'session.lock');
  add(
    'session-lock',
    (await exists(lock)) ? 'blocked' : 'passed',
    (await exists(lock))
      ? 'Existing lock requires owned-process and cleanup review'
      : 'No retained UI session lock',
  );

  try {
    const candidate = await (options.candidateIdentity ?? candidateIdentity)(cache);
    if (candidate.receipt.version !== 3 || candidate.receipt.mode !== 'ordinary-release')
      throw new Error('Build a version 3 ordinary Windows candidate');
    if (
      spec.candidate_sha256 !== candidate.receipt.sha256 ||
      spec.candidate_receipt_sha256 !== candidate.receipt_sha256
    )
      throw new Error('Frozen case and current executable/receipt differ');
    for (const item of candidate.receipt.build_inputs.sources.filter((entry) =>
      entry.path.startsWith('tools/ui-e2e/'),
    )) {
      if ((await hash(owned(base, path.join(base, item.path)))) !== item.sha256)
        throw new Error(`Runner changed after candidate build: ${item.path}`);
    }
    add('candidate', 'passed', {
      executable_sha256: candidate.receipt.sha256,
      receipt_sha256: candidate.receipt_sha256,
    });
  } catch (error) {
    add('candidate', 'blocked', error.message);
  }

  try {
    const seed = spec.runtime_seed;
    if (!seed || !Array.isArray(seed.files) || !seed.files.length || seed.files.length > 65536)
      throw new Error('Frozen runtime seed manifest is missing or invalid');
    const directory = owned(path.join(cache, 'seeds'), path.resolve(base, seed.directory));
    if ((await fsp.realpath(directory)) !== directory)
      throw new Error('Runtime seed directory is redirected');
    const missing = [];
    let bytes = 0;
    const seen = new Set();
    for (const item of seed.files) {
      validateSeedPath(item.path);
      if (
        seen.has(item.path) ||
        !/^[a-f0-9]{64}$/.test(item.sha256 ?? '') ||
        !Number.isSafeInteger(item.size_bytes) ||
        item.size_bytes < 0
      )
        throw new Error(`Invalid or duplicate seed entry: ${item.path}`);
      seen.add(item.path);
      const file = owned(directory, path.join(directory, item.path));
      const stat = await fsp.lstat(file).catch((error) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      if (
        !stat ||
        !stat.isFile() ||
        stat.isSymbolicLink() ||
        stat.size !== item.size_bytes ||
        (await fsp.realpath(file)) !== file
      ) {
        if (missing.length < 10) missing.push(item.path);
      }
      bytes += item.size_bytes;
      if (bytes > 32 * 1024 ** 3) throw new Error('Seed exceeds the 32 GiB acquisition budget');
    }
    if (missing.length)
      throw new Error(
        `Missing or changed seed files (first ${missing.length}): ${missing.join(', ')}`,
      );
    if (!seen.has('tts-runtime.json')) throw new Error('Runtime seed lacks tts-runtime.json');
    const config = await json(path.join(directory, 'tts-runtime.json'));
    const python = owned(directory, config.python_executable);
    seedPython = python;
    const runtime = portableRuntimeRoot(python);
    if (
      path.basename(path.dirname(python)).toLowerCase() !== 'scripts' ||
      path.basename(path.dirname(path.dirname(python))).toLowerCase() !== 'venv'
    )
      throw new Error('Runtime seed must use its portable venv interpreter');
    for (const file of [
      python,
      path.join(runtime, 'venv/pyvenv.cfg'),
      owned(directory, path.join(config.package_root, 'integrity.json')),
    ]) {
      const relative = path.relative(directory, owned(directory, file)).replaceAll('\\', '/');
      if (!seen.has(relative)) throw new Error(`Runtime seed lacks ${relative}`);
    }
    if (!seen.has('project-runtime.json'))
      throw new Error('Runtime seed lacks the media CONTRACT configuration');
    const media = await json(path.join(directory, 'project-runtime.json'));
    if (
      media.version !== 1 ||
      media.package_version !== '0.3.0' ||
      media.python_executable !== config.python_executable ||
      !Array.isArray(media.files) ||
      !media.files.length
    )
      throw new Error('Media CONTRACT configuration differs from the portable runtime');
    const mediaRoot = owned(directory, media.package_root);
    for (const file of media.files) {
      const relative = path
        .relative(directory, owned(mediaRoot, path.join(mediaRoot, file.path)))
        .replaceAll('\\', '/');
      if (!seen.has(relative)) throw new Error(`Runtime seed lacks ${relative}`);
    }
    add('runtime-seed', 'passed', {
      files: seed.files.length,
      bytes,
      note: 'Sizes checked; run verifies every SHA-256 before copying',
    });
  } catch (error) {
    add('runtime-seed', 'blocked', error.message);
  }

  try {
    if (!Array.isArray(spec.component_wheels) || spec.component_wheels.length !== 3)
      throw new Error('Pin TTS, speech CONTRACT and media CONTRACT wheels');
    if (!/^[a-f0-9]{40}$/.test(spec.component_commits?.media_contract ?? ''))
      throw new Error('Pin the media CONTRACT source commit');
    const names = new Set([
      'puza_tts-0.3.0-py3-none-any.whl',
      'voxscript_contract-0.2.0-py3-none-any.whl',
      'voxscript_contract-0.3.0-py3-none-any.whl',
    ]);
    for (const item of spec.component_wheels) {
      const file = owned(path.join(base, '.cache/ui-e2e/wheels'), path.resolve(base, item.path));
      const stat = await fsp.lstat(file);
      if (
        !names.delete(path.basename(file)) ||
        !stat.isFile() ||
        stat.isSymbolicLink() ||
        (await fsp.realpath(file)) !== file ||
        stat.size !== item.size_bytes ||
        (await hash(file)) !== item.sha256
      )
        throw new Error(`Component wheel differs: ${item.path}`);
      if (path.basename(file) === 'voxscript_contract-0.2.0-py3-none-any.whl')
        contractWheel = file;
      if (path.basename(file) === 'voxscript_contract-0.3.0-py3-none-any.whl')
        mediaContractWheel = file;
    }
    add(
      'component-wheels',
      'passed',
      spec.component_wheels.map((item) => item.path),
    );
  } catch (error) {
    add('component-wheels', 'blocked', error.message);
  }

  try {
    if (spec.allow_unverified_neutral !== true) {
      add('technical-voice-schema', 'informational', 'Technical neutral permission is not requested');
    } else {
      if (!seedPython || !contractWheel)
        throw new Error('Pinned Python and CONTRACT wheel are required for schema inspection');
      const code = `import json, sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as wheel:
    schema = json.loads(wheel.read('voxscript_contract/schemas/speech-plan-v1.schema.json'))
field = schema['properties']['review']['properties'].get('technical_reference_permission')
if field != {'$ref': '#/$defs/id'}:
    raise SystemExit('CONTRACT wheel does not accept technical neutral permission')`;
      await execute(seedPython, ['-I', '-B', '-c', code, contractWheel], {
        windowsHide: true,
        timeout: 15000,
        maxBuffer: 8192,
      });
      add('technical-voice-schema', 'passed', 'Pinned CONTRACT wheel accepts technical neutral permission');
    }
  } catch (error) {
    add('technical-voice-schema', 'blocked', error.stderr?.trim() || error.message);
  }

  try {
    if (!seedPython || !mediaContractWheel)
      throw new Error('Pinned media CONTRACT wheel and Python are required');
    const code = `import json, sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as wheel:
    metadata = wheel.read('voxscript_contract-0.3.0.dist-info/METADATA').decode('utf-8')
    schema = json.loads(wheel.read('voxscript_contract/schemas/media-project-v1.schema.json'))
field = schema['properties']['voices']['items']['properties'].get('technical_reference_permission')
if 'Version: 0.3.0' not in metadata or field != {'type': 'string', 'pattern': '^[a-zA-Z0-9_-]{1,128}$'}:
    raise SystemExit('Media CONTRACT wheel does not accept bounded technical voice permission')`;
    await execute(seedPython, ['-I', '-B', '-c', code, mediaContractWheel], {
      windowsHide: true,
      timeout: 15000,
      maxBuffer: 8192,
    });
    add('media-contract-schema', 'passed', 'Pinned media CONTRACT wheel accepts technical voice permission');
  } catch (error) {
    add('media-contract-schema', 'blocked', error.stderr?.trim() || error.message);
  }

  try {
    add('process-admission', 'passed', await (options.requireQuiescent ?? requireQuiescent)());
  } catch (error) {
    add('process-admission', 'blocked', error.message);
  }
  const retained = path.join(base, '.cache/revoice-materials/HRaa8kb1EhE', `${subtitleHash}.srt`);
  const hasRetained = await exists(retained);
  const retainedValid =
    hasRetained &&
    (await hash(retained).then(
      (value) => value === subtitleHash,
      () => false,
    ));
  add(
    'retained-manual-srt',
    retainedValid ? 'passed' : 'informational',
    retainedValid
      ? retained
      : 'Original manual SRT must be acquired and hash-checked by the ordinary UI route',
  );
  return {
    version: 1,
    case_id: spec.case_id ?? null,
    source_url: sourceUrl,
    status: checks.some((item) => item.status === 'blocked') ? 'blocked' : 'ready',
    checks,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2];
  if (!file) throw new Error('Expected a frozen Chinese full-source SPEC path');
  const spec = await json(path.resolve(file), 32 * 1024 * 1024);
  const report = await inspectChineseCase(spec);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (report.status !== 'ready') process.exitCode = 2;
}
