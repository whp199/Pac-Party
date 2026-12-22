// SPDX-License-Identifier: AGPL-3.0-or-later
// electron-builder hook: switches off the parts of Electron that the game does not use, and on Linux puts
// launcher.sh in front of the real program (see there for why). Both in one place because the switches
// are written into the real program, which must happen before the launcher takes its name.
const fs = require('node:fs');
const path = require('node:path');
const { flipFuses, FuseV1Options, FuseVersion } = require('@electron/fuses');

exports.default = async function afterPack(context) {
  const windows = context.electronPlatformName === 'win32';
  const { packager, appOutDir } = context;
  const exe = path.join(appOutDir, windows ? `${packager.appInfo.productFilename}.exe` : packager.executableName);
  await flipFuses(exe, {
    version: FuseVersion.V1,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
  });
  if (windows) return;
  fs.renameSync(exe, path.join(appOutDir, 'pac-party-bin'));
  fs.copyFileSync(path.join(__dirname, 'launcher.sh'), exe);
  fs.chmodSync(exe, 0o755);
};
