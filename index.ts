// Paseo 的 E2EE 与请求 ID 在模块求值时就可能读取这些全局对象，必须早于 Router 加载。
import './src/paseo/polyfills';
import 'expo-router/entry';
