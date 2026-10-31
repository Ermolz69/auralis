import fsp from 'node:fs/promises';
import path from 'node:path';
import { hash, owned, json } from './core.mjs';

export function portableRuntimeRoot(python) {
  const parent = path.dirname(python);
  if (
    path.basename(parent).toLowerCase() === 'scripts' &&
    path.basename(path.dirname(parent)).toLowerCase() === 'venv'
  )
    return path.dirname(path.dirname(parent));
  return path.dirname(parent);
}

export async function configurePortableVenv(runtime) {
  const venv = path.join(runtime, 'venv/pyvenv.cfg');
  const contents = await fsp.readFile(venv, 'utf8');
  if (!/^home\s*=.*$/im.test(contents)) throw new Error('Portable venv has no home setting');
  await fsp.writeFile(
    venv,
    contents
      .replace(/^home\s*=.*$/im, `home = ${path.join(runtime, 'base')}`)
      .replace(/^executable\s*=.*$/im, `executable = ${path.join(runtime, 'base/python.exe')}`)
      .replace(/^command\s*=.*$/im, `command = ${path.join(runtime, 'base/python.exe')} -m venv ${path.join(runtime, 'venv')}`),
  );
}

export async function relocateTts(destination, source, remaining = () => Infinity) {
  const file = path.join(destination, 'tts-runtime.json');
  const config = await json(file);
  const inventoryFile = owned(destination, path.join(config.package_root, 'integrity.json'));
  const inventory = await json(inventoryFile);
  for (const dependency of inventory.dependencies) {
    remaining();
    dependency.path = owned(
      destination,
      path.join(destination, path.relative(source, owned(source, dependency.path))),
    );
    if ((await hash(dependency.path, remaining)) !== dependency.sha256)
      throw new Error('Relocated dependency changed');
  }
  await fsp.writeFile(inventoryFile, JSON.stringify(inventory, null, 2));
  config.integrity_sha256 = await hash(inventoryFile);
  await fsp.writeFile(file, JSON.stringify(config, null, 2));
  const runtime = portableRuntimeRoot(config.python_executable);
  owned(destination, path.join(runtime, 'venv/pyvenv.cfg'));
  await configurePortableVenv(runtime);
  return { inventory_sha256: config.integrity_sha256 };
}
