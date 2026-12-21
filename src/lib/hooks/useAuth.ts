"use client";

import { useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import type { Session, AuthChangeEvent } from "@supabase/supabase-js";
import type { Profile } from "@/lib/supabase/types";

interface AuthState {
  session: Session | null;
  profileRecord: {
    userId: string;
    profile: Profile | null;
  } | null;
  cargando: boolean;
}

const INITIAL_STATE: AuthState = {
  session: null,
  profileRecord: null,
  cargando: supabase != null,
};

const PROFILE_COLUMNS =
  "id, rol, nombre, marca_id, sucursal_id, entidad_emisora_id, created_at";

let state: AuthState = INITIAL_STATE;
let stopAuth: (() => void) | null = null;
let profileRequestId = 0;
let profileInFlightFor: string | null = null;

const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function setState(patch: Partial<AuthState>) {
  state = { ...state, ...patch };
  emit();
}

function loadProfile(userId: string) {
  if (!supabase || profileInFlightFor === userId) return;
  profileInFlightFor = userId;
  const requestId = ++profileRequestId;

  supabase
    .from("profiles")
    .select(PROFILE_COLUMNS)
    .eq("id", userId)
    .single()
    .then(({ data }: { data: unknown }) => {
      if (requestId !== profileRequestId) return;
      setState({
        profileRecord: { userId, profile: data as Profile | null },
      });
    })
    .catch(() => {
      if (requestId !== profileRequestId) return;
      setState({ profileRecord: { userId, profile: null } });
    })
    .finally(() => {
      if (profileInFlightFor === userId) profileInFlightFor = null;
    });
}

function updateSession(session: Session | null) {
  const userId = session?.user?.id ?? null;

  if (!userId) {
    profileRequestId++;
    profileInFlightFor = null;
    setState({ session: null, profileRecord: null });
    return;
  }

  setState({ session });
  if (state.profileRecord?.userId !== userId) {
    loadProfile(userId);
  }
}

function startAuth() {
  if (stopAuth || !supabase) return;

  let active = true;

  supabase.auth
    .getSession()
    .then((result: { data: { session: Session | null } }) => {
      if (!active) return;
      updateSession(result.data.session);
      setState({ cargando: false });
    });

  const {
    data: { subscription },
  } = supabase.auth.onAuthStateChange(
    (_event: AuthChangeEvent, session: Session | null) => {
      if (active) updateSession(session);
    },
  );

  stopAuth = () => {
    active = false;
    subscription.unsubscribe();
    profileRequestId++;
    profileInFlightFor = null;
    state = INITIAL_STATE;
    stopAuth = null;
  };
}

function subscribe(callback: () => void) {
  listeners.add(callback);
  if (listeners.size === 1) startAuth();

  return () => {
    listeners.delete(callback);
    if (listeners.size === 0 && stopAuth) {
      stopAuth();
    }
  };
}

function getSnapshot() {
  return state;
}

function getServerSnapshot() {
  return INITIAL_STATE;
}

export function useAuth() {
  const router = useRouter();
  const { session, profileRecord, cargando } = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );

  const profile =
    profileRecord && profileRecord.userId === session?.user.id
      ? profileRecord.profile
      : null;

  const perfilCargando =
    !!session?.user.id && profileRecord?.userId !== session.user.id;

  const signIn = async (email: string, password: string) => {
    if (!supabase) return { error: new Error("Cliente de Supabase no inicializado.") };
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error };
  };

  const signOut = async () => {
    if (!supabase) {
      updateSession(null);
      router.push("/auth/login");
      return;
    }
    updateSession(null);
    try {
      await supabase.auth.signOut();
    } catch (error) {
      console.error("Error en logout:", error);
    }
    router.push("/auth/login");
  };

  const resetPasswordForEmail = async (email: string) => {
    if (!supabase) return { error: new Error("Cliente de Supabase no inicializado.") };
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth/reset-password`,
    });
    return { error };
  };

  return {
    session,
    profile,
    cargando,
    perfilCargando,
    signIn,
    signOut,
    resetPasswordForEmail,
  };
}
