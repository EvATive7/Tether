// Install globals before Router loads because Paseo E2EE and request IDs may read them at module evaluation.
import './src/paseo/polyfills';
import 'expo-router/entry';
