import { useCallback, useEffect, useState } from "react";
import { api } from "../lib/api";
import type { AdminProfile } from "../types";

const TOKEN_KEY = "gh_admin_token";

export function useAuth() {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY));
  const [admin, setAdmin] = useState<AdminProfile | null>(null);
  const [checking, setChecking] = useState<boolean>(Boolean(localStorage.getItem(TOKEN_KEY)));

  useEffect(() => {
    if (!token) {
      setAdmin(null);
      setChecking(false);
      return;
    }
    let active = true;
    setChecking(true);
    api
      .getMe(token)
      .then((profile) => {
        if (active) setAdmin(profile);
      })
      .catch(() => {
        if (active) {
          localStorage.removeItem(TOKEN_KEY);
          setToken(null);
          setAdmin(null);
        }
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.login(email, password);
    localStorage.setItem(TOKEN_KEY, res.access_token);
    setToken(res.access_token);
    setAdmin(res.admin);
    return res.admin;
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    setToken(null);
    setAdmin(null);
  }, []);

  return { token, admin, checking, isAuthenticated: Boolean(token && admin), login, logout };
}
