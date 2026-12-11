// React Native's Android bundle task unconditionally passes `--reset-cache`. Expo only requires a
// cold Metro cache after transformer/resolver configuration changes, so route the task through a
// tiny wrapper that keeps normal release builds incremental. Set TETHER_RESET_METRO_CACHE=1 to keep
// RN's reset flag for one troubleshooting build.
const { withAppBuildGradle } = require('expo/config-plugins');

const MARK = '// tether:incremental-release-metro-cache';
const DEFAULT_CLI = /    cliFile = new File\(\["node", "--print", "require\.resolve\('@expo\/cli', \{ paths: \[require\.resolve\('expo\/package\.json'\)\] \}\)"\]\.execute\(null, rootDir\)\.text\.trim\(\)\)/;
const WRAPPED_CLI = `    ${MARK}\n    cliFile = new File(projectRoot, "scripts/expo-export-embed.js")`;

function patchGradle(contents) {
  if (contents.includes(MARK)) return contents;
  if (!DEFAULT_CLI.test(contents)) {
    throw new Error('with-release-bundle-cache: could not find Expo CLI configuration — the Expo template may have changed');
  }
  return contents.replace(DEFAULT_CLI, WRAPPED_CLI);
}

module.exports = function withReleaseBundleCache(config) {
  return withAppBuildGradle(config, (cfg) => {
    cfg.modResults.contents = patchGradle(cfg.modResults.contents);
    return cfg;
  });
};

module.exports.patchGradle = patchGradle;
