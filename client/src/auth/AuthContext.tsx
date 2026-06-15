import { createContext, useContext, useState, type ReactNode } from 'react';
import type { AuthUser } from '../api/types.ts';
import { api } from '../api/client.ts';
import { getUser, setSession, clearSession } from './tokenStore.ts';

interface AuthContextValue {
  user: AuthUser | null;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (businessName: string, email: string, password: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(() => getUser());

  const login = async (email: string, password: string) => {
    const { token, user: u } = await api.login(email, password);
    setSession(token, u);
    setUser(u);
  };

  const register = async (businessName: string, email: string, password: string) => {
    const { token, user: u } = await api.register(businessName, email, password);
    setSession(token, u);
    setUser(u);
  };

  const logout = () => {
    clearSession();
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, isAuthenticated: !!user, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
