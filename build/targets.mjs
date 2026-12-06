export const ELECTRON_VERSION = '44.9.1';
export const SIDECAR_TAG = 'v2.2.7';
export const SIDECAR_VERSION = SIDECAR_TAG.replace(/^v/, '');
export const PTY_VERSION = '1.2.0-beta.12';

export const TARGETS = {
  'win32-x64': {
    platform: 'win32',
    arch: 'x64',
    electronKey: 'win32-x64',
    sidecarAsset: 'opencode-windows-x64.zip',
    sidecarName: 'opencode-cli.exe',
    ptyPackage: '@lydell/node-pty-win32-x64',
    archive: 'zip',
  },
  'win32-arm64': {
    platform: 'win32',
    arch: 'arm64',
    electronKey: 'win32-arm64',
    sidecarAsset: 'opencode-windows-arm64.zip',
    sidecarName: 'opencode-cli.exe',
    ptyPackage: '@lydell/node-pty-win32-arm64',
    archive: 'zip',
  },
  'darwin-arm64': {
    platform: 'darwin',
    arch: 'arm64',
    electronKey: 'darwin-arm64',
    sidecarAsset: 'opencode-darwin-arm64.zip',
    sidecarName: 'opencode-cli',
    ptyPackage: '@lydell/node-pty-darwin-arm64',
    archive: 'zip',
  },
  'darwin-x64': {
    platform: 'darwin',
    arch: 'x64',
    electronKey: 'darwin-x64',
    sidecarAsset: 'opencode-darwin-x64.zip',
    sidecarName: 'opencode-cli',
    ptyPackage: '@lydell/node-pty-darwin-x64',
    archive: 'zip',
  },
  'linux-x64': {
    platform: 'linux',
    arch: 'x64',
    electronKey: 'linux-x64',
    sidecarAsset: 'opencode-linux-x64.tar.gz',
    sidecarName: 'opencode-cli',
    ptyPackage: '@lydell/node-pty-linux-x64',
    archive: 'zip',
  },
  'linux-arm64': {
    platform: 'linux',
    arch: 'arm64',
    electronKey: 'linux-arm64',
    sidecarAsset: 'opencode-linux-arm64.tar.gz',
    sidecarName: 'opencode-cli',
    ptyPackage: '@lydell/node-pty-linux-arm64',
    archive: 'zip',
  },
};

export const ALL_TARGETS = Object.keys(TARGETS);

export function resolveTarget(id) {
  const target = TARGETS[id];
  if (!target) {
    throw new Error(`unknown target: ${id} (have: ${ALL_TARGETS.join(', ')})`);
  }
  return { id, ...target };
}

export function artifactName(version, target) {
  return `deepcode-${version}-${target.platform}-${target.arch}.zip`;
}
