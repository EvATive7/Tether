// Metro's default cache lives in %TEMP%\metro-cache, which Windows Storage Sense / Disk Cleanup
// purges — the next release build then reports "Bundler cache is empty, rebuilding" and spends
// minutes bundling. Keep the cache inside the project instead (gitignored, safe to delete).
// `metro-cache` is the package that ships Metro's FileStore; it is already installed as part of
// Metro itself.
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');
const { FileStore } = require('metro-cache');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// The EAS build runner hands Metro separate restore/output directories (EXPO_METRO_CACHE_*),
// so leave its cache stores alone when they are in use.
if (!process.env.EXPO_METRO_CACHE_OUTPUT_DIR && !process.env.EXPO_METRO_CACHE_RESTORE_DIR) {
  config.cacheStores = [
    new FileStore({
      root: path.join(__dirname, '.metro-cache'),
    }),
  ];
}

module.exports = config;
