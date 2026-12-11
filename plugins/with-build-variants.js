// Dual build variants and release signing; see AGENTS.md "Build variants" and "Version management".
// - debug (and debugOptimized, which inherits it): package name gets a .debug suffix, version name gets -debug,
//   app name becomes "Tether Debug", so it can live next to the release build on the same phone.
// - release: signs with android/app/release.jks plus KEYSTORE_PASSWORD / KEY_ALIAS / KEY_PASSWORD when it exists,
//   otherwise falls back to debug signing (handy for local test builds).
// Both variants share the same icon.
const fs = require('fs');
const path = require('path');
const { withAppBuildGradle, withDangerousMod } = require('expo/config-plugins');

const MARK = '// tether:build-variants';
const DEBUG_NAME = 'Tether Debug';
const DEBUG_RES_SETS = ['debug', 'debugOptimized'];

const SIGNING_BLOCK = `        release {
            ${MARK}
            if (file('release.jks').exists()) {
                storeFile file('release.jks')
                storePassword System.getenv('KEYSTORE_PASSWORD')
                keyAlias System.getenv('KEY_ALIAS')
                keyPassword System.getenv('KEY_PASSWORD')
            }
        }
`;

function replaceOnce(src, pattern, replacement, what) {
  if (!pattern.test(src)) throw new Error(`with-build-variants: could not find ${what} — the Expo template may have changed`);
  return src.replace(pattern, replacement);
}

function patchGradle(src) {
  if (src.includes(MARK)) return src;
  // Add release right after signingConfigs { debug {...} }
  src = replaceOnce(
    src,
    /(signingConfigs\s*\{\s*debug\s*\{[^}]*\}\n)/,
    `$1${SIGNING_BLOCK}`,
    'signingConfigs.debug',
  );
  // buildTypes.debug: package name / version name suffixes
  src = replaceOnce(
    src,
    /(buildTypes\s*\{\s*debug\s*\{\s*\n\s*signingConfig signingConfigs\.debug\n)/,
    `$1            applicationIdSuffix ".debug"\n            versionNameSuffix "-debug"\n`,
    'buildTypes.debug',
  );
  // buildTypes.release: use the real keystore when one exists
  src = replaceOnce(
    src,
    /(buildTypes\s*\{[\s\S]*?\n\s*release\s*\{[^}]*?)signingConfig signingConfigs\.debug\n/,
    `$1signingConfig file('release.jks').exists() ? signingConfigs.release : signingConfigs.debug\n`,
    'buildTypes.release.signingConfig',
  );
  return src;
}

module.exports = function withBuildVariants(config) {
  config = withAppBuildGradle(config, (cfg) => {
    cfg.modResults.contents = patchGradle(cfg.modResults.contents);
    return cfg;
  });
  return withDangerousMod(config, [
    'android',
    (cfg) => {
      for (const set of DEBUG_RES_SETS) {
        const dir = path.join(cfg.modRequest.platformProjectRoot, 'app', 'src', set, 'res', 'values');
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(
          path.join(dir, 'strings.xml'),
          `<resources>\n  <string name="app_name">${DEBUG_NAME}</string>\n</resources>\n`,
        );
      }
      return cfg;
    },
  ]);
};
