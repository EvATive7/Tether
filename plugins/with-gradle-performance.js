// Raise the Gradle JVM limits and enable the build cache for local Android builds. The default
// template ships -Xmx2048m, which is not enough for R8 minification and Kotlin on a release build,
// and the build cache is disabled. Configuration cache stays off: React Native / Expo plugins are
// not reliably compatible with it yet.
//
// reactNativeArchitectures is deliberately left untouched — CI passes
// `-PreactNativeArchitectures=arm64-v8a` and local builds keep the template default.
const { withGradleProperties } = require('expo/config-plugins');

const PROPERTIES = {
  'org.gradle.jvmargs': '-Xmx6g -XX:MaxMetaspaceSize=1g -XX:+HeapDumpOnOutOfMemoryError -Dfile.encoding=UTF-8',
  'org.gradle.caching': 'true',
  'org.gradle.parallel': 'true',
  'kotlin.daemon.jvmargs': '-Xmx3g',
};

function withGradlePerformance(config) {
  return withGradleProperties(config, (cfg) => {
    let appended = false;
    for (const [key, value] of Object.entries(PROPERTIES)) {
      const existing = cfg.modResults.find((entry) => entry.type === 'property' && entry.key === key);
      if (existing) {
        existing.value = value;
        continue;
      }
      // Keep the generated file readable: append the new block after a single blank line.
      if (!appended) cfg.modResults.push({ type: 'empty' });
      cfg.modResults.push({ type: 'property', key, value });
      appended = true;
    }
    return cfg;
  });
}

module.exports = withGradlePerformance;
module.exports.PROPERTIES = PROPERTIES;
