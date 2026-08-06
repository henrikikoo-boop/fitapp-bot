import { Slot } from 'expo-router';
import { MobileAuthProvider, MobileQueryProvider } from '@fitapp/mobile-core';
import { supabase } from '../src/runtime';

export default function RootLayout() {
  return <MobileQueryProvider><MobileAuthProvider client={supabase}><Slot /></MobileAuthProvider></MobileQueryProvider>;
}
