import { browser } from '$app/environment';
import { writable } from 'svelte/store';
import type { UsuarioSesionDto } from '@alfoncompani/shared';

const KEY_TOKEN = 'alfoncompani_token';
const KEY_USUARIO = 'alfoncompani_usuario';

export interface EstadoSesion {
  token: string | null;
  usuario: UsuarioSesionDto | null;
}

function cargarEstadoInicial(): EstadoSesion {
  if (!browser) {
    return { token: null, usuario: null };
  }
  const token = localStorage.getItem(KEY_TOKEN);
  const rawUsuario = localStorage.getItem(KEY_USUARIO);
  let usuario: UsuarioSesionDto | null = null;
  if (rawUsuario) {
    try {
      usuario = JSON.parse(rawUsuario) as UsuarioSesionDto;
    } catch {
      localStorage.removeItem(KEY_USUARIO);
    }
  }
  return { token, usuario };
}

function crearAuthStore() {
  const { subscribe, set, update } = writable<EstadoSesion>(
    cargarEstadoInicial(),
  );

  return {
    subscribe,
    guardarSesion(token: string, usuario: UsuarioSesionDto) {
      if (browser) {
        localStorage.setItem(KEY_TOKEN, token);
        localStorage.setItem(KEY_USUARIO, JSON.stringify(usuario));
      }
      set({ token, usuario });
    },
    actualizarUsuario(usuario: UsuarioSesionDto) {
      if (browser) {
        localStorage.setItem(KEY_USUARIO, JSON.stringify(usuario));
      }
      update((actual) => ({ ...actual, usuario }));
    },
    limpiarSesion() {
      if (browser) {
        localStorage.removeItem(KEY_TOKEN);
        localStorage.removeItem(KEY_USUARIO);
      }
      set({ token: null, usuario: null });
    },
  };
}

export const authStore = crearAuthStore();
