import fsp from 'node:fs/promises';
import path from 'node:path';
import { runInstaller, installerBudget } from './installer.mjs';
import { root, owned, json, hash } from './core.mjs';

export async function installComponents(
  profile,
  wheels,
  remaining = () => 300000,
  signal,
  onInstaller,
  inputRoot = root,
) {
  if (!Array.isArray(wheels) || ![2, 3].includes(wheels.length))
    throw new Error('Pin both TTS wheels and the optional media CONTRACT wheel');
  const names = new Set([
    'puza_tts-0.3.0-py3-none-any.whl',
    'voxscript_contract-0.2.0-py3-none-any.whl',
    ...(wheels.length === 3 ? ['voxscript_contract-0.3.0-py3-none-any.whl'] : []),
  ]);
  const inputs = [];
  let mediaWheel;
  for (const item of wheels) {
    remaining();
    const file = owned(
      path.join(inputRoot, '.cache/ui-e2e/wheels'),
      path.resolve(inputRoot, item.path),
    );
    if (
      !names.delete(path.basename(file)) ||
      (await fsp.realpath(file)) !== file ||
      (await fsp.stat(file)).size !== item.size_bytes ||
      (await hash(file, remaining)) !== item.sha256
    )
      throw new Error('Pinned component wheel differs');
    if (path.basename(file) === 'voxscript_contract-0.3.0-py3-none-any.whl')
      mediaWheel = file;
    else inputs.push(file);
  }
  const configFile = path.join(profile, 'tts-runtime.json');
  const config = await json(configFile);
  const inventory = await json(path.join(config.package_root, 'integrity.json'));
  const directory = owned(
    profile,
    path.join(profile, 'tts/packages', wheels.filter((item) => !item.path.endsWith('voxscript_contract-0.3.0-py3-none-any.whl')).map((item) => item.sha256.slice(0, 12)).join('-')),
  );
  if (
    await fsp.access(directory).then(
      () => true,
      () => false,
    )
  )
    throw new Error('Component target already exists');
  installerBudget(remaining, signal);
  const mediaDirectory = mediaWheel
    ? owned(profile, path.join(profile, 'project-contract/packages', wheels.find((item) => item.path.endsWith('voxscript_contract-0.3.0-py3-none-any.whl')).sha256.slice(0, 32)))
    : null;
  if (mediaDirectory && await fsp.access(mediaDirectory).then(() => true, () => false))
    throw new Error('Media CONTRACT target already exists');
  const log = await fsp.open(path.join(profile, 'component-install.log'), 'wx');
  try {
    await runInstaller(
      config.python_executable,
      [
        '-I',
        '-B',
        '-m',
        'pip',
        'install',
        '--no-index',
        '--no-deps',
        '--no-compile',
        '--target',
        directory,
        ...inputs,
      ],
      {
        windowsHide: true,
        stdio: ['ignore', log.fd, log.fd],
        env: {
          ...process.env,
          PYTHONHOME: '',
          PYTHONPATH: '',
          PIP_NO_INDEX: '1',
          PYTHONDONTWRITEBYTECODE: '1',
        },
      },
      remaining,
      signal,
      onInstaller,
    );
    if (mediaWheel)
      await runInstaller(
        config.python_executable,
        [
          '-I', '-B', '-m', 'pip', 'install', '--no-index', '--no-deps', '--no-compile',
          '--target', mediaDirectory, mediaWheel,
        ],
        {
          windowsHide: true,
          stdio: ['ignore', log.fd, log.fd],
          env: {
            ...process.env,
            PYTHONHOME: '',
            PYTHONPATH: '',
            PIP_NO_INDEX: '1',
            PYTHONDONTWRITEBYTECODE: '1',
          },
        },
        remaining,
        signal,
        onInstaller,
      );
  } finally {
    await log.close();
  }
  const files = [];
  async function scan(current) {
    for (const entry of await fsp.readdir(current, { withFileTypes: true })) {
      remaining();
      if (entry.name === '__pycache__' || entry.name.endsWith('.pyc')) continue;
      const file = path.join(current, entry.name);
      if (entry.isSymbolicLink()) throw new Error('Component package contains redirected files');
      if (entry.isDirectory()) await scan(file);
      else
        files.push({ path: path.relative(directory, file), sha256: await hash(file, remaining) });
      if (files.length > 4096) throw new Error('Component package exceeds its file budget');
    }
  }
  await scan(directory);
  inventory.package_files = files;
  const inventoryFile = path.join(directory, 'integrity.json');
  await fsp.writeFile(inventoryFile, JSON.stringify(inventory, null, 2));
  config.package_root = directory;
  config.profile_root = path.join(directory, 'share/puza-tts/profiles');
  config.integrity_sha256 = await hash(inventoryFile);
  await fsp.writeFile(configFile, JSON.stringify(config, null, 2));
  let mediaFiles = null;
  if (mediaDirectory) {
    mediaFiles = [];
    async function scanMedia(current) {
      for (const entry of await fsp.readdir(current, { withFileTypes: true })) {
        remaining();
        if (entry.name === '__pycache__' || entry.name.endsWith('.pyc')) continue;
        const file = path.join(current, entry.name);
        if (entry.isSymbolicLink()) throw new Error('Media CONTRACT contains redirected files');
        if (entry.isDirectory()) await scanMedia(file);
        else mediaFiles.push({
          path: path.relative(mediaDirectory, file).replaceAll('\\', '/'),
          sha256: await hash(file, remaining),
        });
        if (mediaFiles.length > 4096) throw new Error('Media CONTRACT exceeds its file budget');
      }
    }
    await scanMedia(mediaDirectory);
    const mediaConfigFile = path.join(profile, 'project-runtime.json');
    const mediaConfig = await json(mediaConfigFile);
    mediaConfig.package_root = mediaDirectory;
    mediaConfig.package_version = '0.3.0';
    mediaConfig.files = mediaFiles;
    await fsp.writeFile(mediaConfigFile, JSON.stringify(mediaConfig, null, 2));
  }
  return {
    wheels,
    package_files: files.length,
    integrity_sha256: config.integrity_sha256,
    media_contract_files: mediaFiles?.length ?? null,
    models_loaded: false,
    voices_modified: false,
  };
}
