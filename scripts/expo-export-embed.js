#!/usr/bin/env node

// React Native's Android bundle task always passes --reset-cache, even though Expo only needs the
// cache cleared after transformer/config changes. Keep normal release builds incremental while
// retaining an explicit escape hatch for troubleshooting.
if (!process.env.TETHER_RESET_METRO_CACHE) {
  process.argv = process.argv.filter((arg) => arg !== '--reset-cache');
}

require(require.resolve('@expo/cli', {
  paths: [require.resolve('expo/package.json')],
}));
