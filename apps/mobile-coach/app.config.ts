import type { ExpoConfig } from 'expo/config';

const config: ExpoConfig = {
  name: 'Ascenda Coach',
  slug: 'ascenda-coach',
  version: '0.1.0',
  orientation: 'portrait',
  scheme: 'ascenda-coach',
  userInterfaceStyle: 'automatic',
  plugins: ['expo-router', 'expo-secure-store'],
  ios: { bundleIdentifier: 'com.fitapp.coach', supportsTablet: false },
  android: { package: 'com.fitapp.coach' },
  extra: {
    eas: { projectId: process.env.EAS_PROJECT_ID_COACH ?? process.env.EAS_PROJECT_ID ?? '00000000-0000-0000-0000-000000000000' },
  },
};

export default config;
