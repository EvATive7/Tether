// Windows caps native build paths at 260 characters, and the CMake/Ninja intermediates of
// gesture-handler and the other native modules overflow that limit. What actually fixes it is a
// short staging directory: this plugin moves every module's C++ staging dir out of %TEMP%
// (which Storage Sense / Disk Cleanup purges, forcing full native rebuilds) to a short, stable
// `~/.tcxx/<module-hash>`. Set TETHER_CXX_DIR to move the parent directory elsewhere.
//
// `-DCMAKE_OBJECT_PATH_MAX=80` does not help — CMake ignores values below 128 and the generated
// object file names stay long — so the plugin no longer injects it and strips stale occurrences
// left behind by earlier versions of this plugin. Both mods are idempotent across prebuild runs.
const { withAppBuildGradle, withProjectBuildGradle } = require('expo/config-plugins');

const MARK = 'tether:short-cxx-dir';
const OBJECT_PATH_FLAG = /-DCMAKE_OBJECT_PATH_MAX=\d+/g;
/** The `externalNativeBuild { cmake { arguments … } }` line the old plugin injected into defaultConfig. */
const LEGACY_APP_BLOCK = /\n[ \t]*externalNativeBuild \{ cmake \{ arguments "-DCMAKE_OBJECT_PATH_MAX=\d+" \} \}/g;
/** The old `// -DCMAKE_OBJECT_PATH_MAX=80` + subprojects block (ends at the first unindented `}`). */
const LEGACY_SUBPROJECTS_BLOCK = /\/\/ -DCMAKE_OBJECT_PATH_MAX=80\nsubprojects \{ sub ->\n[\s\S]*?\n\}\n/;

const SUBPROJECT_BLOCK = `// ${MARK}
// Keep every module's C++ staging directory on a short, stable path outside %TEMP%.
subprojects { sub ->
  ['com.android.application', 'com.android.library'].each { id ->
    sub.pluginManager.withPlugin(id) {
      sub.androidComponents.finalizeDsl { ext ->
        def cxxParent = System.getenv('TETHER_CXX_DIR')
        if (!cxxParent) {
          cxxParent = new File(System.getProperty('user.home'), '.tcxx').absolutePath
        }
        def topCmake = ext.externalNativeBuild?.cmake
        if (topCmake != null) {
          topCmake.buildStagingDirectory = new File(cxxParent, Integer.toHexString(sub.name.hashCode()))
        }
        def defaultCmake = ext.defaultConfig?.externalNativeBuild?.cmake
        if (defaultCmake != null) {
          defaultCmake.arguments.removeIf { it.startsWith('-DCMAKE_OBJECT_PATH_MAX=') }
        }
      }
    }
  }
}
`;

function stripLegacyObjectPathFlags(contents) {
  return contents.replace(LEGACY_APP_BLOCK, '').replace(OBJECT_PATH_FLAG, '');
}

function patchAppGradle(contents) {
  // Nothing to add: the staging directory is a project-wide concern. Only clean up old injections.
  return stripLegacyObjectPathFlags(contents);
}

function patchProjectGradle(contents) {
  // Remove the old block first: stripping its flags would also rewrite the marker comment.
  let next = contents.replace(LEGACY_SUBPROJECTS_BLOCK, '');
  next = stripLegacyObjectPathFlags(next);
  if (next.includes(MARK)) return next;
  return next.replace(
    /apply plugin:\s*["']expo-root-project["']/,
    (match) => `${SUBPROJECT_BLOCK}\n${match}`,
  );
}

module.exports = function withShortObjectPaths(config) {
  config = withAppBuildGradle(config, (cfg) => {
    cfg.modResults.contents = patchAppGradle(cfg.modResults.contents);
    return cfg;
  });
  return withProjectBuildGradle(config, (cfg) => {
    cfg.modResults.contents = patchProjectGradle(cfg.modResults.contents);
    return cfg;
  });
};

module.exports.patchAppGradle = patchAppGradle;
module.exports.patchProjectGradle = patchProjectGradle;
