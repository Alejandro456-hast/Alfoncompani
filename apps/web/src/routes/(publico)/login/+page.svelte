<script lang="ts">
  import { goto } from '$app/navigation';
  import { api, ApiError } from '$lib/api';
  import { authStore } from '$lib/stores/auth';

  let correo = $state('');
  let password = $state('');
  let cargando = $state(false);
  let errorMensaje = $state<string | null>(null);

  const cuentasPrueba = [
    { etiqueta: 'ADMIN', correo: 'admin@alfoncompani.bo', pass: 'Admin2026!' },
    { etiqueta: 'RECEPCION', correo: 'recepcion@alfoncompani.bo', pass: 'Recepcion2026!' },
    { etiqueta: 'MANTENIMIENTO', correo: 'mantenimiento@alfoncompani.bo', pass: 'Mant2026!' },
    { etiqueta: 'CLIENTE', correo: 'cliente@alfoncompani.bo', pass: 'Cliente2026!' },
  ];

  function rellenarCuenta(c: string, p: string) {
    correo = c;
    password = p;
    errorMensaje = null;
  }

  async function manejarLogin(event: SubmitEvent) {
    event.preventDefault();
    errorMensaje = null;
    cargando = true;

    try {
      const respuesta = await api.login(correo, password);
      authStore.guardarSesion(respuesta.accessToken, respuesta.usuario);
      await goto('/sesion');
    } catch (error) {
      if (error instanceof ApiError) {
        errorMensaje = `[HTTP ${error.status}] ${error.message}`;
      } else {
        errorMensaje = 'Ocurrió un error inesperado al iniciar sesión.';
      }
    } finally {
      cargando = false;
    }
  }
</script>

<div class="max-w-md mx-auto bg-white border border-slate-200 rounded-lg p-6 shadow-sm space-y-5">
  <div>
    <h1 class="text-lg font-bold text-slate-900">Iniciar sesión</h1>
    <p class="text-xs text-slate-500 mt-1">
      Accede con tu cuenta registrada de AlfonCompani.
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

  <form onsubmit={manejarLogin} class="space-y-4">
    <div class="space-y-1">
      <label for="correo" class="block text-sm font-medium text-slate-700">
        Correo electrónico
      </label>
      <input
        id="correo"
        type="email"
        bind:value={correo}
        required
        autocomplete="email"
        placeholder="usuario@alfoncompani.bo"
        class="w-full px-3 py-2 border border-slate-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
      />
    </div>

    <div class="space-y-1">
      <label for="password" class="block text-sm font-medium text-slate-700">
        Contraseña
      </label>
      <input
        id="password"
        type="password"
        bind:value={password}
        required
        autocomplete="current-password"
        placeholder="••••••••"
        class="w-full px-3 py-2 border border-slate-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
      />
    </div>

    <button
      type="submit"
      disabled={cargando}
      class="w-full py-2.5 px-4 rounded-md bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-50"
    >
      {cargando ? 'Verificando...' : 'Ingresar'}
    </button>
  </form>

  <div class="border-t border-slate-200 pt-4 space-y-2">
    <p class="text-xs font-medium text-slate-500">Acceso rápido de pruebas locales:</p>
    <div class="grid grid-cols-2 gap-2">
      {#each cuentasPrueba as cuenta}
        <button
          type="button"
          onclick={() => rellenarCuenta(cuenta.correo, cuenta.pass)}
          class="px-2 py-1.5 text-xs border border-slate-300 rounded hover:bg-slate-100 text-slate-700"
        >
          {cuenta.etiqueta}
        </button>
      {/each}
    </div>
  </div>

  <p class="text-xs text-center text-slate-600">
    ¿Aún no tienes cuenta?
    <a href="/registro" class="font-medium text-slate-900 underline">Regístrate como cliente</a>
  </p>
</div>
