// 双版本与发布签名，见 AGENTS.md「构建变体」「版本管理」。
// - debug（及继承它的 debugOptimized）：包名加 .debug、版本名加 -debug、应用名「Tether Debug」，可与正式版同装一台手机。
// - release：android/app/release.jks 存在时用它和 KEYSTORE_PASSWORD / KEY_ALIAS / KEY_PASSWORD 签名，否则退回 debug 签名（本地试打包用）。
// 图标两版共用。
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
  if (!pattern.test(src)) throw new Error(`with-build-variants: 找不到 ${what}，Expo 模板可能变了`);
  return src.replace(pattern, replacement);
}

function patchGradle(src) {
  if (src.includes(MARK)) return src;
  // signingConfigs { debug {...} } 之后加 release
  src = replaceOnce(
    src,
    /(signingConfigs\s*\{\s*debug\s*\{[^}]*\}\n)/,
    `$1${SIGNING_BLOCK}`,
    'signingConfigs.debug',
  );
  // buildTypes.debug：包名 / 版本名后缀
  src = replaceOnce(
    src,
    /(buildTypes\s*\{\s*debug\s*\{\s*\n\s*signingConfig signingConfigs\.debug\n)/,
    `$1            applicationIdSuffix ".debug"\n            versionNameSuffix "-debug"\n`,
    'buildTypes.debug',
  );
  // buildTypes.release：有正式 keystore 就用它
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
