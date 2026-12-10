// Windows 上 C++ 中间文件路径会超过 260 字符导致 ninja 失败。
// 把 .cxx 放到系统临时目录的短路径下，并给所有模块传 -DCMAKE_OBJECT_PATH_MAX=80
// （Ninja 只拿中间文件名本身和它比较，设 200 不生效），超长的中间路径都会被 CMake 改成哈希短名。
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
