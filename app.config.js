// The version comes only from the git tag: CI derives VERSION_NAME / VERSION_CODE from it and passes them in
// as environment variables, see AGENTS.md "Version management". Never hard-code a version here or in app.json.
// Local builds do not have those variables, so they use the development placeholder.
module.exports = ({ config }) => ({
  ...config,
  version: process.env.VERSION_NAME || '0.0.0',
  android: {
    ...config.android,
    versionCode: Number(process.env.VERSION_CODE) || 1,
  },
});
