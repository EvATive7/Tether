// On Windows the C++ intermediate file paths exceed 260 characters and ninja fails.
// Move .cxx under a short path in the system temp directory and pass -DCMAKE_OBJECT_PATH_MAX=80 to every
// module (Ninja compares only the intermediate file name itself against it, so 200 does not work); CMake then
// rewrites overlength intermediate paths into hashed short names.
const { withAppBuildGradle, withProjectBuildGradle } = require('expo/config-plugins');

const MARK = '-DCMAKE_OBJECT_PATH_MAX=80';
const SUBPROJECT_BLOCK = `// ${MARK}
subprojects { sub ->
  ['com.android.application', 'com.android.library'].each { id ->
    sub.pluginManager.withPlugin(id) {
      sub.androidComponents.finalizeDsl { ext ->
        def topCmake = ext.externalNativeBuild?.cmake
        if (topCmake != null) {
          topCmake.buildStagingDirectory = new File(System.getProperty('java.io.tmpdir'), "tcxx/\${Integer.toHexString(sub.name.hashCode())}")
        }
        def cmake = ext.defaultConfig?.externalNativeBuild?.cmake
        if (cmake != null) {
          cmake.arguments.removeIf { it.startsWith('-DCMAKE_OBJECT_PATH_MAX=') }
          cmake.arguments.add('${MARK}')
        }
      }
    }
  }
}
`;

module.exports = function withShortObjectPaths(config) {
  config = withAppBuildGradle(config, (cfg) => {
    cfg.modResults.contents = cfg.modResults.contents.replace(/-DCMAKE_OBJECT_PATH_MAX=\d+/g, MARK);
    if (!cfg.modResults.contents.includes(MARK)) {
      cfg.modResults.contents = cfg.modResults.contents.replace(
        /defaultConfig\s*\{/,
        (m) => `${m}\n        externalNativeBuild { cmake { arguments "${MARK}" } }`,
      );
    }
    return cfg;
  });
  return withProjectBuildGradle(config, (cfg) => {
    if (!cfg.modResults.contents.includes(MARK)) {
      cfg.modResults.contents = cfg.modResults.contents.replace(
        /apply plugin:\s*["']expo-root-project["']/,
        (m) => `${SUBPROJECT_BLOCK}\n${m}`,
      );
    }
    return cfg;
  });
};
