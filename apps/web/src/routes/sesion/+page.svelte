<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { api, ApiError } from '$lib/api';
  import { authStore } from '$lib/stores/auth';
  import type { UsuarioSesionDto } from '@alfoncompani/shared';

  let perfil = $state<UsuarioSesionDto | null>(null);
  let cargandoPerfil = $state(false);
  let errorPerfil = $state<string | null>(null);

  let resultadoPrueba = $state<{
    endpoint: string;
    estado: 'ok' | 'error';
    codigoHttp: number;
    detalle: string;
  } | null>(null);

  async function cargarPerfilEnVivo() {
    const token = $authStore.token;
    if (!token) {
      perfil = null;
      return;
    }

    cargandoPerfil = true;
    errorPerfil = null;
    try {
      const datos = await api.obtenerPerfil(token);
      perfil = datos;
      authStore.actualizarUsuario(datos);
    } catch (error) {
      if (error instanceof ApiError) {
        errorPerfil = `[HTTP ${error.status}] ${error.message}`;
        if (error.status === 401 || error.status === 403) {
          authStore.limpiarSesion();
          perfil = null;
        }
      } else {
        errorPerfil = 'No se pudo consultar el perfil actual.';
      }
    } finally {
      cargandoPerfil = false;
    }
  }

  async function probarEndpoint(tipo: 'usuarios' | 'roles' | 'auditoria') {
    const token = $authStore.token;
    if (!token) return;

    const ruta = `/api/${tipo}`;
    try {
      let data: unknown;
      if (tipo === 'usuarios') {
        data = await api.listarUsuarios(token);
      } else if (tipo === 'roles') {
        data = await api.listarRoles(token);
      } else {
        data = await api.listarAuditoria(token, 5);
      }

      resultadoPrueba = {
        endpoint: ruta,
        estado: 'ok',
        codigoHttp: 200,
        detalle: JSON.stringify(data, null, 2),
      };
    } catch (error) {
      if (error instanceof ApiError) {
        resultadoPrueba = {
          endpoint: ruta,
          estado: 'error',
          codigoHttp: error.status,
          detalle: error.message,
        };
      }
    }
  }

  async function manejarLogout() {
    const token = $authStore.token;
    if (token) {
      try {
        await api.logout(token);
      } catch {
        // Limpiar sesión local aunque el token haya expirado
      }
    }
    authStore.limpiarSesion();
    await goto('/login');
  }

  onMount(() => {
    void cargarPerfilEnVivo();
  });
</script>

<div class="space-y-5">
  {#if !$authStore.token}
    <div class="bg-white border border-slate-200 rounded-lg p-6 text-center space-y-3">
      <h1 class="text-lg font-bold text-slate-900">No hay una sesión activa</h1>
      <p class="text-sm text-slate-600">
        Inicia sesión para verificar tu token JWT, rol y permisos RBAC.
      </p>
      <a
        href="/login"
        class="inline-block px-4 py-2 rounded-md bg-slate-900 text-white text-sm font-medium hover:bg-slate-800"
      >
        Ir a Iniciar Sesión
      </a>
    </div>
  {:else}
    <section class="bg-white border border-slate-200 rounded-lg p-6 shadow-sm space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-lg font-bold text-slate-900">Prueba de Sesión Activa (JWT + RBAC)</h1>
          <p class="text-xs text-slate-500">
            Datos consultados en vivo desde <code>GET /api/auth/perfil</code>
          </p>
        </div>
        <div class="flex gap-2">
          <button
            type="button"
            onclick={cargarPerfilEnVivo}
            class="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md hover:bg-slate-100"
          >
            Recargar perfil
          </button>
          <button
            type="button"
            onclick={manejarLogout}
            class="px-3 py-1.5 text-xs font-medium bg-red-600 text-white rounded-md hover:bg-red-700"
          >
            Cerrar sesión
          </button>
        </div>
      </div>

      {#if errorPerfil}
        <div class="p-3 rounded bg-red-50 border border-red-200 text-red-800 text-sm">
          {errorPerfil}
        </div>
      {/if}

      {#if cargandoPerfil}
        <p class="text-sm text-slate-500">Cargando perfil autenticado...</p>
      {:else if perfil}
        <div class="grid sm:grid-cols-2 gap-3 text-sm bg-slate-50 p-4 rounded-md border border-slate-200">
          <div><span class="font-medium text-slate-500">Nombre:</span> {perfil.nombreCompleto}</div>
          <div><span class="font-medium text-slate-500">Correo:</span> {perfil.correo}</div>
          <div><span class="font-medium text-slate-500">CI/NIT:</span> {perfil.ciNit}</div>
          <div><span class="font-medium text-slate-500">Teléfono:</span> {perfil.telefono}</div>
          <div>
            <span class="font-medium text-slate-500">Rol:</span>
            <span class="ml-1 px-2 py-0.5 text-xs font-semibold rounded bg-slate-900 text-white">
              {perfil.rol}
            </span>
          </div>
          <div>
            <span class="font-medium text-slate-500">Estado:</span> {perfil.estado} (Strikes: {perfil.strikesAcumulados})
          </div>
        </div>

        <div class="space-y-2">
          <h2 class="text-sm font-semibold text-slate-800">
            Permisos RBAC activos ({perfil.permisos.length})
          </h2>
          <div class="flex flex-wrap gap-1.5">
            {#each perfil.permisos as permiso}
              <span class="px-2 py-0.5 text-xs bg-emerald-50 text-emerald-800 border border-emerald-200 rounded">
                {permiso}
              </span>
            {/each}
          </div>
        </div>
      {/if}
    </section>

    <section class="bg-white border border-slate-200 rounded-lg p-6 shadow-sm space-y-4">
      <div>
        <h2 class="text-base font-bold text-slate-900">Verificación de Endpoints RBAC y Auditoría</h2>
        <p class="text-xs text-slate-500">
          Prueba la respuesta real del backend (HTTP 200 para ADMIN, HTTP 403 para roles sin permiso).
        </p>
      </div>

      <div class="flex flex-wrap gap-2">
        <button
          type="button"
          onclick={() => probarEndpoint('usuarios')}
          class="px-3 py-2 text-xs font-medium rounded-md border border-slate-300 hover:bg-slate-100"
        >
          Probar GET /api/usuarios
        </button>
        <button
          type="button"
          onclick={() => probarEndpoint('roles')}
          class="px-3 py-2 text-xs font-medium rounded-md border border-slate-300 hover:bg-slate-100"
        >
          Probar GET /api/roles
        </button>
        <button
          type="button"
          onclick={() => probarEndpoint('auditoria')}
          class="px-3 py-2 text-xs font-medium rounded-md border border-slate-300 hover:bg-slate-100"
        >
          Probar GET /api/auditoria
        </button>
      </div>

      {#if resultadoPrueba}
        <div
          class="rounded-md border p-3 text-xs space-y-2 {resultadoPrueba.estado === 'ok'
            ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
            : 'bg-amber-50 border-amber-200 text-amber-950'}"
        >
          <div class="font-semibold">
            {resultadoPrueba.endpoint} → HTTP {resultadoPrueba.codigoHttp}
          </div>
          <pre class="overflow-x-auto max-h-72 bg-white/80 p-2 rounded border border-slate-200">{resultadoPrueba.detalle}</pre>
        </div>
      {/if}
    </section>
  {/if}
</div>
