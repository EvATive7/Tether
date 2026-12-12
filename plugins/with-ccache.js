// Route every native module's C/C++ compilation through ccache when TETHER_CCACHE points at a ccache binary.
// CI sets it so the compiled objects survive between runs (see .github/actions/setup-android-build); without
// the variable the generated build is unchanged. ccache matches on file contents, so freshly installed
// node_modules (new mtimes) still hit the cache, which is why it is used instead of caching CMake / Ninja
// intermediates directly. The NDK toolchain turns -DANDROID_CCACHE into CMAKE_<LANG>_COMPILER_LAUNCHER.
const { withProjectBuildGradle } = require('expo/config-plugins');

const MARK = 'tether:ccache';

const SUBPROJECT_BLOCK = `// ${MARK}
// Compile native modules through ccache when TETHER_CCACHE is set (CI only).
subprojects { sub ->
  ['com.android.application', 'com.android.library'].each { id ->
    sub.pluginManager.withPlugin(id) {
      sub.androidComponents.finalizeDsl { ext ->
        def ccache = System.getenv('TETHER_CCACHE')
        // Added to every module: React Native sets the app's CMake path in its own finalizeDsl, so the
        // path is not reliably known here, and the argument is ignored by modules without CMake.
        if (ccache) ext.defaultConfig.externalNativeBuild.cmake.arguments("-DANDROID_CCACHE=\${ccache}")
      }
    }
  }
}
`;

function patchProjectGradle(contents) {
  if (contents.includes(MARK)) return contents;
  const anchor = /apply plugin:\s*["']expo-root-project["']/;
  if (!anchor.test(contents)) {
    throw new Error('with-ccache: could not find the expo-root-project plugin — the Expo template may have changed');
  }
  return contents.replace(anchor, (match) => `${SUBPROJECT_BLOCK}\n${match}`);
}

module.exports = function withCcache(config) {
  return withProjectBuildGradle(config, (cfg) => {
    cfg.modResults.contents = patchProjectGradle(cfg.modResults.contents);
    return cfg;
  });
};

module.exports.patchProjectGradle = patchProjectGradle;
