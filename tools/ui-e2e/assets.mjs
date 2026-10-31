import fsp from 'node:fs/promises';
import path from 'node:path';
import { root, storage, owned, hash, json, idPattern } from './core.mjs';
import { configurePortableVenv } from './relocate.mjs';

const id = process.argv[2];
const resume = process.argv[3] === 'resume';
if (!idPattern.test(id ?? '')) throw new Error('Supply a new component seed identity');
const destination = owned(path.join(storage, 'seeds'), path.join(storage, 'seeds', id));
const sourceRoot = path.join(process.env.APPDATA, 'com.auralis.desktop');
const config = await json(path.join(sourceRoot, 'tts-runtime.json'));
const project = await json(path.join(sourceRoot, 'project-runtime.json'));
const inventory = await json(path.join(config.package_root, 'integrity.json'));
if ((await hash(path.join(config.package_root, 'integrity.json'))) !== config.integrity_sha256)
  throw new Error('Installed component inventory differs');
if (
  project.version !== 1 ||
  project.package_version !== '0.3.0' ||
  typeof project.python_executable !== 'string' ||
  project.python_executable.toLowerCase() !== config.python_executable.toLowerCase() ||
  typeof project.package_root !== 'string' ||
  !Array.isArray(project.files) ||
  !project.files.length
)
  throw new Error('Installed media CONTRACT is unavailable or differs from the TTS runtime');
const projectPackage = owned(sourceRoot, project.package_root);
const releaseManifest = await json(
  path.join(
    root,
    'modules/auralis-translate/models/releases/hy_mt2_1_8b_q4_k_m.windows_x64_cpu.experimental.json',
  ),
);
const downloadRoot = path.resolve(
  process.env.AURALIS_TRANSLATION_DOWNLOAD_ROOT ??
    path.join(path.dirname(root), 'auralis-translate/.cache/install-sources'),
);
const downloads = [
  releaseManifest.model.file,
  releaseManifest.model.license.notice,
  releaseManifest.runtime.license.notice,
  releaseManifest.runtime.variants[0].archive,
];
const installedRuntime = path.dirname(path.dirname(config.python_executable));
const runtimeRelative = path.join('tts/runtime', path.basename(installedRuntime));
const portableBase = path.join(installedRuntime, 'base/python.exe');
const portableVenv = path.join(installedRuntime, 'venv/pyvenv.cfg');
const present = async (file) =>
  fsp.lstat(file).then(
    (stat) => stat.isFile() && !stat.isSymbolicLink(),
    (error) => {
      if (error.code === 'ENOENT') return false;
      throw error;
    },
  );
const hasBase = await present(portableBase);
const hasVenv = await present(portableVenv);
if (hasBase !== hasVenv)
  throw new Error('Installed Python runtime has an incomplete base/venv layout');
let baseSource = null;
if (!hasBase) {
  const venvConfig = path.join(installedRuntime, 'pyvenv.cfg');
  if (!(await present(venvConfig)))
    throw new Error('Installed Python venv configuration is missing');
  const home = (await fsp.readFile(venvConfig, 'utf8')).match(/^home\s*=\s*(.+)$/im)?.[1].trim();
  if (!home || !path.isAbsolute(home) || !(await present(path.join(home, 'python.exe'))))
    throw new Error('Installed Python base interpreter is missing');
  baseSource = home;
}
for (const asset of downloads) {
  const file = path.join(downloadRoot, asset.filename);
  const stat = await fsp.lstat(file).catch((error) => {
    if (error.code === 'ENOENT')
      throw new Error(`Translation acquisition input is missing: ${file}`);
    throw error;
  });
  if (
    !stat.isFile() ||
    stat.isSymbolicLink() ||
    stat.size !== asset.bytes ||
    (await hash(file)) !== asset.sha256
  )
    throw new Error(`Translation acquisition input differs: ${file}`);
}
let total = 0;
let count = 0;
const deadline = Date.now() + 1800000;
async function copy(source, relative, expected) {
  const target = owned(destination, path.join(destination, relative));
  const stat = await fsp.stat(source);
  if (!stat.isFile()) throw new Error(`Expected component file: ${relative}`);
  total += stat.size;
  if (++count > 65536 || total > 32 * 1024 ** 3 || Date.now() > deadline)
    throw new Error('Component seed budget exceeded');
  const digest = await hash(source);
  if (expected && digest !== expected) throw new Error(`Component pin differs: ${relative}`);
  await fsp.mkdir(path.dirname(target), { recursive: true });
  const exists = await fsp.lstat(target).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (exists && !resume) throw new Error('Component target already exists');
  if (!exists)
    await fsp.copyFile(source, target, (await import('node:fs')).constants.COPYFILE_EXCL);
  if ((await hash(target)) !== digest) throw new Error(`Component copy differs: ${relative}`);
  if (count % 1000 === 0) process.stdout.write(`Copied ${count} files, ${total} bytes\n`);
}
async function tree(source, relative) {
  for (const item of await fsp.readdir(source, { withFileTypes: true })) {
    if (item.name === '__pycache__' || item.name.endsWith('.pyc')) continue;
    if (item.isSymbolicLink()) throw new Error('Runtime trees must not contain redirected files');
    const next = path.join(source, item.name);
    if (item.isDirectory()) await tree(next, path.join(relative, item.name));
    else if (item.isFile()) await copy(next, path.join(relative, item.name));
  }
}
{
  await fsp.mkdir(path.dirname(destination), { recursive: true });
  if (resume) {
    if ((await fsp.realpath(destination)) !== destination) throw new Error('Redirected seed');
    if (
      await fsp.access(path.join(storage, 'seeds', `${id}.json`)).then(
        () => true,
        () => false,
      )
    )
      throw new Error('Completed seeds cannot be resumed');
  } else await fsp.mkdir(destination, { recursive: false });
  const packageRelative = path.join('tts/packages', path.basename(config.package_root));
  const projectRelative = path.join(
    'project-contract/packages',
    path.basename(project.package_root),
  );
  const voiceRelative = path.join('tts/voice-stores', path.basename(config.voice_store));
  if (baseSource) {
    await tree(baseSource, path.join(runtimeRelative, 'base'));
    await tree(installedRuntime, path.join(runtimeRelative, 'venv'));
  } else await tree(installedRuntime, runtimeRelative);
  await configurePortableVenv(path.join(destination, runtimeRelative));
  await tree(config.package_root, packageRelative);
  await tree(projectPackage, projectRelative);
  await tree(config.voice_store, voiceRelative);
  for (const file of project.files) {
    if (
      typeof file.path !== 'string' ||
      file.path.split('/').some((part) => !part || part === '.' || part === '..') ||
      file.path.includes('\\') ||
      file.path.includes(':') ||
      (await hash(path.join(destination, projectRelative, file.path))) !== file.sha256
    )
      throw new Error(`Installed media CONTRACT pin differs: ${file.path}`);
  }
  for (const item of inventory.model_files)
    await copy(
      path.join(config.model_cache, item.path),
      path.join('tts/model-cache', item.path),
      item.sha256,
    );
  for (const item of inventory.package_files)
    if ((await hash(path.join(destination, packageRelative, item.path))) !== item.sha256)
      throw new Error('Installed package pin differs');
  for (const item of inventory.dependencies) {
    const relative = path.relative(installedRuntime, owned(installedRuntime, item.path));
    const target = path.join(destination, runtimeRelative, baseSource ? 'venv' : '', relative);
    if ((await hash(target)) !== item.sha256) throw new Error('Native dependency differs');
    item.path = target;
  }
  const inventoryFile = path.join(destination, packageRelative, 'integrity.json');
  await fsp.writeFile(inventoryFile, JSON.stringify(inventory, null, 2));
  const seeded = {
    ...config,
    python_executable: path.join(destination, runtimeRelative, 'venv/Scripts/python.exe'),
    package_root: path.join(destination, packageRelative),
    voice_store: path.join(destination, voiceRelative),
    profile_root: path.join(destination, packageRelative, 'share/puza-tts/profiles'),
    model_cache: path.join(destination, 'tts/model-cache'),
    integrity_sha256: await hash(inventoryFile),
  };
  await fsp.writeFile(path.join(destination, 'tts-runtime.json'), JSON.stringify(seeded, null, 2));
  await fsp.writeFile(
    path.join(destination, 'project-runtime.json'),
    JSON.stringify(
      {
        ...project,
        python_executable: seeded.python_executable,
        package_root: path.join(destination, projectRelative),
      },
      null,
      2,
    ),
  );
  for (const asset of downloads)
    await copy(
      path.join(downloadRoot, asset.filename),
      path.join('cache/translation-downloads', asset.filename),
      asset.sha256,
    );
  const files = [];
  async function scan(directory) {
    for (const item of await fsp.readdir(directory, { withFileTypes: true })) {
      const file = path.join(directory, item.name);
      if (item.isDirectory()) await scan(file);
      else
        files.push({
          path: path.relative(destination, file).replaceAll('\\', '/'),
          size_bytes: (await fsp.stat(file)).size,
          sha256: await hash(file),
        });
    }
  }
  await scan(destination);
  const manifest = { directory: path.relative(root, destination).replaceAll('\\', '/'), files };
  await fsp.writeFile(
    path.join(storage, 'seeds', `${id}.json`),
    JSON.stringify(manifest, null, 2),
    { flag: 'wx' },
  );
  process.stdout.write(
    `Prepared ${files.length} component files; voice bytes and qualification preserved\n`,
  );
}
