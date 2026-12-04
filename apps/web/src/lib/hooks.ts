'use client';
import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import * as React from 'react';
import { toast } from 'sonner';
import { api, ApiError } from './api';
import { getSocket } from './socket';

export interface NavItem { key: string; label: string; href: string; icon: string; permission: string }
export interface NavSection { key: string; label: string; items: NavItem[] }

export interface Me {
  user: {
    id: number; username: string; displayName: string; avatarUrl: string | null; discordId: string | null; grade: number; rawGrade: number;
    gradeLabel: string; gradeSource: string; departments: { id: number; key: string; name: string; role: string }[]; totpEnabled: boolean; theme: string; timezone: string;
  };
  permissions: string[];
  restriction: 'mfa_pending' | 'password_change' | 'mfa_setup' | null;
  navigation: NavSection[];
  session: { method: string; expiresAt: string };
  features: { discord: boolean };
}

export function useMe() {
  return useQuery({ queryKey: ['me'], queryFn: () => api<Me>('/auth/me'), staleTime: 30_000, retry: false });
}

export function useCan() {
  const { data } = useMe();
  return (perm: string) => Boolean(data?.permissions.includes(perm));
}

export function useApi<T>(key: QueryKey, path: string | null, opts: { refetchInterval?: number; enabled?: boolean } = {}) {
  return useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api<T>(path!, { signal }),
    enabled: path !== null && (opts.enabled ?? true),
    ...(opts.refetchInterval ? { refetchInterval: opts.refetchInterval } : {}),
  });
}

/** Mutación con toasts e invalidación de consultas. */
export function useAction<TBody = unknown, TRes = unknown>(opts: {
  method?: string;
  path: string | ((b: TBody) => string);
  invalidate?: QueryKey[];
  success?: string | ((r: TRes) => string | null);
  onSuccess?: (r: TRes) => void;
}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: TBody) => api<TRes>(typeof opts.path === 'function' ? opts.path(body) : opts.path, { method: opts.method ?? 'POST', body }),
    onSuccess: (r) => {
      const msg = typeof opts.success === 'function' ? opts.success(r) : opts.success;
      if (msg) toast.success(msg);
      for (const k of opts.invalidate ?? []) void qc.invalidateQueries({ queryKey: k });
      opts.onSuccess?.(r);
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'No se pudo completar la acción.'),
  });
}

/** Invalida consultas cuando llega un evento Socket.IO (los datos se vuelven a pedir con permisos del backend). */
export function useRealtimeInvalidate(events: string[], keys: QueryKey[]) {
  const qc = useQueryClient();
  const sig = events.join('|');
  const keySig = JSON.stringify(keys);
  React.useEffect(() => {
    const s = getSocket();
    const list = JSON.parse(keySig) as QueryKey[];
    const h = () => { for (const k of list) void qc.invalidateQueries({ queryKey: k }); };
    for (const e of sig.split('|')) s.on(e, h);
    return () => { for (const e of sig.split('|')) s.off(e, h); };
  }, [qc, sig, keySig]);
}
