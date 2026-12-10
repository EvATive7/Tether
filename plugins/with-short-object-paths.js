// Windows 上 C++ 中间文件路径会超过 260 字符导致 ninja 失败。
// 交叉编译 Android 时 CMAKE_OBJECT_PATH_MAX 默认 1000，不会自动缩短；
// 设成 80 后（Ninja 只拿中间文件名本身和它比较），超长的中间文件名会被 CMake 改成哈希短名。
const { withAppBuildGradle } = require('expo/config-plugins');

const MARK = '-DCMAKE_OBJECT_PATH_MAX=80';

module.exports = function withShortObjectPaths(config) {
  return withAppBuildGradle(config, (cfg) => {
    if (!cfg.modResults.contents.includes(MARK)) {
      cfg.modResults.contents = cfg.modResults.contents.replace(
        /defaultConfig\s*\{/,
        (m) => `${m}\n        externalNativeBuild { cmake { arguments "${MARK}" } }`,
      );
    }
    return cfg;
  });
};
