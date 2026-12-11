// 版本只来自 git tag：CI 从 tag 算出 VERSION_NAME / VERSION_CODE 并通过环境变量传入，见 AGENTS.md「版本管理」。
// 不要在这里或 app.json 里手写版本号。本地构建没有这两个变量，用开发占位值。
module.exports = ({ config }) => ({
  ...config,
  version: process.env.VERSION_NAME || '0.0.0',
  android: {
    ...config.android,
    versionCode: Number(process.env.VERSION_CODE) || 1,
  },
});
