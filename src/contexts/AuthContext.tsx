import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  User,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile as updateFirebaseProfile,
} from 'firebase/auth';
import { auth, friendlyAuthError, googleProvider, testConnection } from '../lib/firebase';
import { ensureUserProfiles, saveUserProfile } from '../lib/firestoreService';
import { UserProfile } from '../types/watchtogether';

interface AuthContextValue {
  firebaseUser: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  getIdToken: (forceRefresh?: boolean) => Promise<string | null>;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string, username: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  refreshVerificationStatus: () => Promise<boolean>;
  updateUserProfile: (updates: { username: string; avatarUrl: string; bio: string }) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);

  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        try {
          const prof = await ensureUserProfiles({
            uid: user.uid,
            email: user.email,
            displayName: user.displayName,
            photoURL: user.photoURL,
            emailVerified: user.emailVerified,
          });
          setProfile(prof);
        } catch (err) {
          console.error('Failed to hydrate user profile:', err);
          setProfile({
            uid: user.uid,
            email: user.email || '',
            username: user.displayName || user.email?.split('@')[0] || 'Viewer',
            avatarUrl: user.photoURL || '',
            bio: '',
            emailVerified: user.emailVerified,
          });
        }
      } else {
        setProfile(null);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const getIdToken = useCallback(async (forceRefresh = false): Promise<string | null> => {
    if (!auth.currentUser) return null;
    try {
      return await auth.currentUser.getIdToken(forceRefresh);
    } catch {
      return null;
    }
  }, []);

  const signInWithGoogle = useCallback(async () => {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      throw new Error(friendlyAuthError(err));
    }
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (err) {
      throw new Error(friendlyAuthError(err));
    }
  }, []);

  const signUpWithEmail = useCallback(async (email: string, password: string, username: string) => {
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      const cleanName = username.trim().slice(0, 50) || email.split('@')[0] || 'Viewer';
      await updateFirebaseProfile(cred.user, { displayName: cleanName });
      try {
        await sendEmailVerification(cred.user);
      } catch {
        // Non-fatal if rate limited
      }
      setProfile({
        uid: cred.user.uid,
        email: cred.user.email || email.trim(),
        username: cleanName,
        avatarUrl: cred.user.photoURL || '',
        bio: '',
        emailVerified: cred.user.emailVerified,
      });
    } catch (err) {
      throw new Error(friendlyAuthError(err));
    }
  }, []);

  const resetPassword = useCallback(async (email: string) => {
    try {
      await sendPasswordResetEmail(auth, email.trim());
    } catch (err) {
      throw new Error(friendlyAuthError(err));
    }
  }, []);

  const resendVerificationEmail = useCallback(async () => {
    if (!auth.currentUser) return;
    try {
      await sendEmailVerification(auth.currentUser);
    } catch (err) {
      throw new Error(friendlyAuthError(err));
    }
  }, []);

  const refreshVerificationStatus = useCallback(async (): Promise<boolean> => {
    if (!auth.currentUser) return false;
    await reload(auth.currentUser);
    const updated = auth.currentUser;
    await updated.getIdToken(true);
    setFirebaseUser(updated);
    if (updated.emailVerified) {
      const prof = await ensureUserProfiles({
        uid: updated.uid,
        email: updated.email,
        displayName: updated.displayName,
        photoURL: updated.photoURL,
        emailVerified: true,
      });
      setProfile(prof);
      return true;
    }
    return false;
  }, []);

  const updateUserProfile = useCallback(
    async (updates: { username: string; avatarUrl: string; bio: string }) => {
      if (!auth.currentUser) throw new Error('You must be signed in.');
      const saved = await saveUserProfile(auth.currentUser.uid, updates);
      await updateFirebaseProfile(auth.currentUser, {
        displayName: saved.username,
        photoURL: saved.avatarUrl || null,
      });
      setProfile((prev) => (prev ? { ...prev, ...saved } : prev));
    },
    []
  );

  const logout = useCallback(async () => {
    await signOut(auth);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        authReady,
        getIdToken,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        resetPassword,
        resendVerificationEmail,
        refreshVerificationStatus,
        updateUserProfile,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
