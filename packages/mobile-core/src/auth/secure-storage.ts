import * as SecureStore from 'expo-secure-store';

/** Supabase-compatible storage adapter. No auth tokens are placed in AsyncStorage. */
export const secureSessionStorage = {
  getItem: (key: string) => SecureStore.getItemAsync(key),
  setItem: (key: string, value: string) => SecureStore.setItemAsync(key, value),
  removeItem: (key: string) => SecureStore.deleteItemAsync(key),
};
