import React, { createContext, useContext, useState, useEffect } from 'react';
import {
  onAuthStateChanged, signInWithEmailAndPassword, signOut, sendPasswordResetEmail,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import type { User } from '../data/mockData';
import { auth, db } from '../firebase';
import { DEMO_MODE } from '../config';
import { dbGetUsers, dbUpdateUser, dbSetSyncContext, dbClearLocalData } from '../dbAdapter';

const ROLES: User['role'][] = ['Admin', 'Owner', 'Headmaster', 'HOD', 'Teacher', 'Cashier', 'Parent'];

interface AuthContextType {
  currentUser: User | null;
  setCurrentUser: (user: User | null) => void;
  /** Demo mode only: sign in as one of the sample profiles. */
  login: (uid: string) => boolean;
  /** Production: Firebase email + password sign-in. Throws with a readable message on failure. */
  signInWithEmail: (email: string, password: string) => Promise<void>;
  /** Production: email a link to set or reset the password. */
  resetPassword: (email: string) => Promise<void>;
  logout: () => void;
  switchUserByRole: (role: User['role']) => void;
  users: User[];
  refreshUsers: () => void;
  /** True while Firebase restores a session on page load. */
  authLoading: boolean;
  /** Set when a signed-in account has no school/role yet. */
  authError: string | null;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const friendlyAuthError = (err: unknown): string => {
  const code = (err as { code?: string })?.code || '';
  if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found')) {
    return 'That email and password do not match an account.';
  }
  if (code.includes('too-many-requests')) return 'Too many attempts. Wait a few minutes, or reset your password.';
  if (code.includes('network')) return 'No internet connection. Sign-in needs to be online the first time.';
  if (code.includes('user-disabled')) return 'This account has been switched off by your school.';
  return 'Sign-in failed. Please try again.';
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [authLoading, setAuthLoading] = useState(!DEMO_MODE);
  const [authError, setAuthError] = useState<string | null>(null);

  const refreshUsers = () => {
    setUsers(dbGetUsers());
  };

  // Keep the user list fresh as cloud data arrives.
  useEffect(() => {
    const onData = () => setUsers(dbGetUsers());
    window.addEventListener('sh_data_updated', onData);
    return () => window.removeEventListener('sh_data_updated', onData);
  }, []);

  // Demo mode: restore the picked profile from sessionStorage.
  useEffect(() => {
    if (!DEMO_MODE) return;
    refreshUsers();
    const savedUid = sessionStorage.getItem('sh_session_uid');
    if (savedUid) {
      const user = dbGetUsers().find(u => u.uid === savedUid && u.isActive);
      if (user) setCurrentUser(user);
    }
  }, []);

  // Production: Firebase Auth session + custom claims (role, schoolId).
  useEffect(() => {
    if (DEMO_MODE) return;
    return onAuthStateChanged(auth, async fbUser => {
      setAuthError(null);
      if (!fbUser) {
        dbSetSyncContext(null);
        setCurrentUser(null);
        setAuthLoading(false);
        return;
      }
      try {
        const token = await fbUser.getIdTokenResult(true);
        const role = token.claims.role as User['role'] | undefined;
        const schoolId = token.claims.schoolId as string | undefined;
        if (!role || !schoolId || !ROLES.includes(role)) {
          setAuthError('Your account is not linked to a school yet. Ask your school administrator to finish setting it up.');
          await signOut(auth);
          return;
        }
        dbSetSyncContext({ uid: fbUser.uid, role, schoolId });

        let profile = dbGetUsers().find(u => u.uid === fbUser.uid);
        if (!profile) {
          try {
            const snap = await getDoc(doc(db, 'users', fbUser.uid));
            if (snap.exists()) profile = snap.data() as User;
          } catch { /* offline: fall back to the token below */ }
        }
        setCurrentUser({
          uid: fbUser.uid,
          fullName: profile?.fullName || fbUser.displayName || fbUser.email || 'User',
          phone: profile?.phone || fbUser.phoneNumber || '',
          email: fbUser.email || profile?.email,
          isActive: true,
          ...profile,
          role, // the signed token, not the cached profile, decides the role
        });
        setUsers(dbGetUsers());
      } catch (err) {
        console.error('Failed to load account', err);
        setAuthError('Could not load your account. Check your connection and try again.');
      } finally {
        setAuthLoading(false);
      }
    });
  }, []);

  const login = (uid: string): boolean => {
    if (!DEMO_MODE) return false;
    const user = dbGetUsers().find(u => u.uid === uid);
    if (user && user.isActive) {
      setCurrentUser(user);
      sessionStorage.setItem('sh_session_uid', uid);
      return true;
    }
    return false;
  };

  const signInWithEmail = async (email: string, password: string) => {
    setAuthError(null);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (err) {
      throw new Error(friendlyAuthError(err), { cause: err });
    }
  };

  const resetPassword = async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  };

  const logout = () => {
    setCurrentUser(null);
    sessionStorage.removeItem('sh_session_uid');
    if (!DEMO_MODE) {
      dbClearLocalData(); // shared school computers: don't leave records behind
      signOut(auth).catch(err => console.error('Sign-out failed', err));
    }
  };

  const switchUserByRole = (role: User['role']) => {
    if (!DEMO_MODE) return; // real accounts get their role from the server only
    const allUsers = dbGetUsers();
    let user = allUsers.find(u => u.role === role);
    if (!user) {
      user = {
        uid: `u-${role.toLowerCase()}-default`,
        fullName: `${role} Account`,
        role: role,
        phone: '+233200000000',
        isActive: true,
        email: `${role.toLowerCase()}@scholarhub.edu.gh`
      };
      dbUpdateUser(user);
      setUsers(dbGetUsers());
    }
    setCurrentUser(user);
  };

  return (
    <AuthContext.Provider value={{
      currentUser,
      setCurrentUser,
      login,
      signInWithEmail,
      resetPassword,
      logout,
      switchUserByRole,
      users,
      refreshUsers,
      authLoading,
      authError,
    }}>
      {children}
    </AuthContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
