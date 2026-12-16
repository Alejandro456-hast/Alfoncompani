<script lang="ts">
  import { goto } from '$app/navigation';
  import { api, ApiError } from '$lib/api';
  import { authStore } from '$lib/stores/auth';

  let ciNit = $state('');
  let nombreCompleto = $state('');
  let correo = $state('');
  let telefono = $state('');
  let password = $state('');
  let cargando = $state(false);
  let errorMensaje = $state<string | null>(null);

  async function manejarRegistro(event: SubmitEvent) {
    event.preventDefault();
    errorMensaje = null;
    cargando = true;

    try {
      const respuesta = await api.register({
        ciNit,
        nombreCompleto,
        correo,
        telefono,
        password,
      });
      authStore.guardarSesion(respuesta.accessToken, respuesta.usuario);
      await goto('/sesion');
    } catch (error) {
      if (error instanceof ApiError) {
        errorMensaje = `[HTTP ${error.status}] ${error.message}`;
      } else {
        errorMensaje = 'Ocurrió un error inesperado al registrar la cuenta.';
      }
    } finally {
      cargando = false;
    }
  }
</script>

<div class="max-w-md mx-auto bg-white border border-slate-200 rounded-lg p-6 shadow-sm space-y-5">
  <div>
    <h1 class="text-lg font-bold text-slate-900">Registro de Cliente</h1>
    <p class="text-xs text-slate-500 mt-1">
      Crea tu cuenta para reservar espacios deportivos y salones en AlfonCompani.
    </p>
  </div>

  {#if errorMensaje}
    <div
      role="alert"
      class="p-3 rounded-md bg-red-50 border border-red-200 text-red-800 text-sm"
    >
      {errorMensaje}
    </div>
  {/if}

  <form onsubmit={manejarRegistro} class="space-y-3">
    <div class="space-y-1">
      <label for="ciNit" class="block text-sm font-medium text-slate-700">CI / NIT</label>
      <input
        id="ciNit"
        type="text"
        bind:value={ciNit}
        required
        placeholder="Ej. 8492015 LP"
        class="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
      />
    </div>

    <div class="space-y-1">
      <label for="nombreCompleto" class="block text-sm font-medium text-slate-700">
        Nombre completo
      </label>
      <input
        id="nombreCompleto"
        type="text"
        bind:value={nombreCompleto}
        required
        placeholder="Ej. Ana Paula Mendoza"
        class="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
      />
    </div>

    <div class="space-y-1">
      <label for="correo" class="block text-sm font-medium text-slate-700">
        Correo electrónico
      </label>
      <input
        id="correo"
        type="email"
        bind:value={correo}
        required
        placeholder="correo@ejemplo.bo"
        class="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
      />
    </div>

    <div class="space-y-1">
      <label for="telefono" class="block text-sm font-medium text-slate-700">
        Teléfono / WhatsApp
      </label>
      <input
        id="telefono"
        type="tel"
        bind:value={telefono}
        required
        placeholder="76543210"
        class="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
      />
    </div>

    <div class="space-y-1">
      <label for="password" class="block text-sm font-medium text-slate-700">
        Contraseña (mín. 8 caracteres, mayúscula, minúscula y número)
      </label>
      <input
        id="password"
        type="password"
        bind:value={password}
        required
        minlength="8"
        placeholder="ClaveSegura2026"
        class="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
      />
    </div>

    <button
      type="submit"
      disabled={cargando}
      class="w-full py-2.5 px-4 rounded-md bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-50"
    >
      {cargando ? 'Registrando...' : 'Crear cuenta'}
    </button>
  </form>

  <p class="text-xs text-center text-slate-600">
    ¿Ya tienes cuenta?
    <a href="/login" class="font-medium text-slate-900 underline">Inicia sesión</a>
  </p>
</div>
