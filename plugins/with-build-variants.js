// Build variants and release signing; see AGENTS.md "Build variants" and "Version management".
// - debug (and debugOptimized, which inherits it): package name gets a .debug suffix, version name gets -debug,
//   app name becomes "Tether Debug", so it can live next to the release build on the same phone.
// - release: signs with android/app/release.jks plus KEYSTORE_PASSWORD / KEY_ALIAS / KEY_PASSWORD when it exists,
//   otherwise falls back to debug signing (handy for local test builds).
// - staging: a standard release build (embedded JS, R8, same signing rules) with a .staging package suffix and
//   the name "Tether Staging", so a standalone test build can live next to the official release.
// All variants share the same icon.
const fs = require('fs');
const path = require('path');
const { withAppBuildGradle, withDangerousMod } = require('expo/config-plugins');

const MARK = '// tether:build-variants';
const STAGING_MARK = '// tether:staging';
const DEBUG_NAME = 'Tether Debug';
const STAGING_NAME = 'Tether Staging';
const VARIANT_NAMES = {
  debug: DEBUG_NAME,
  debugOptimized: DEBUG_NAME,
  staging: STAGING_NAME,
};

// initWith copies release's signing, minify and shrink settings; matchingFallbacks makes libraries that only
// publish debug / release variants resolve to release. React Native bundles JS for every variant outside
// react.debuggableVariants (debug, debugOptimized), so staging embeds its bundle like release does.
const STAGING_BLOCK = `        staging {
            ${STAGING_MARK}
            initWith release
            applicationIdSuffix ".staging"
            versionNameSuffix "-staging"
            matchingFallbacks = ['release']
        }
`;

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
  if (!src.includes(MARK)) src = patchDebugAndRelease(src);
  if (!src.includes(STAGING_MARK)) src = patchStaging(src);
  return src;
}

// buildTypes.staging goes right after buildTypes.release, which it inherits from.
function patchStaging(src) {
  return replaceOnce(
    src,
    /(buildTypes\s*\{[\s\S]*?\n\s*release\s*\{[^}]*\}\n)/,
    `$1${STAGING_BLOCK}`,
    'buildTypes.release',
  );
}

function patchDebugAndRelease(src) {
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
      for (const [set, name] of Object.entries(VARIANT_NAMES)) {
        const dir = path.join(cfg.modRequest.platformProjectRoot, 'app', 'src', set, 'res', 'values');
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(
          path.join(dir, 'strings.xml'),
          `<resources>\n  <string name="app_name">${name}</string>\n</resources>\n`,
        );
      }
      return cfg;
    },
  ]);
};
