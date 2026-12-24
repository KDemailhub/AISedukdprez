import { signInWithGoogle } from '@/lib/firebase';

type SignInOptions = {
  redirect_uri?: string;
  extraParams?: Record<string, string>;
};

export const lovable = {
  auth: {
    signInWithOAuth: async (
      provider: 'google' | 'apple' | 'microsoft' | 'lovable',
      _opts?: SignInOptions,
    ) => {
      if (provider !== 'google') {
        return { error: new Error('Please sign in with Google.') };
      }
      try {
        await signInWithGoogle();
        return { error: null };
      } catch (e: any) {
        if (e?.code === 'auth/popup-closed-by-user') {
          return { error: new Error('Sign-in popup was closed before completing.') };
        }
        return { error: e instanceof Error ? e : new Error(String(e)) };
      }
    },
  },
};
