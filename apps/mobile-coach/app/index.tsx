import { Redirect } from 'expo-router';
import { useMobileAuth } from '@fitapp/mobile-core';

export default function Index() {
  const { loading, session } = useMobileAuth();
  if (loading) return null;
  return <Redirect href={session ? '/(app)' : '/(auth)'} />;
}
