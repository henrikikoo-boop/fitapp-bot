import type { ExpoConfig } from 'expo/config';

const config: ExpoConfig = {
  name: 'Ascenda',
  slug: 'ascenda-student',
  version: '0.1.0',
  orientation: 'portrait',
  scheme: 'ascenda',
  userInterfaceStyle: 'automatic',
  plugins: ['expo-router', 'expo-secure-store'],
  ios: { bundleIdentifier: 'com.fitapp.student', supportsTablet: false },
  android: { package: 'com.fitapp.student' },
  extra: {
    eas: { projectId: process.env.EAS_PROJECT_ID_STUDENT ?? process.env.EAS_PROJECT_ID ?? '00000000-0000-0000-0000-000000000000' },
  },
};

export default config;
