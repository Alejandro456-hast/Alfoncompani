<script lang="ts">
  import '../app.css';
  import { authStore } from '$lib/stores/auth';
  import { PermisoCodigo, RolNombre } from '@alfoncompani/shared';
  import type { Snippet } from 'svelte';

  let { children }: { children: Snippet } = $props();

  const permisosAdminInfra = [
    PermisoCodigo.GESTIONAR_ESPACIOS,
    PermisoCodigo.GESTIONAR_TARIFAS,
    PermisoCodigo.GESTIONAR_SERVICIOS,
    PermisoCodigo.GESTIONAR_COMBOS,
  ];

  let puedeGestionarInfra = $derived(
    Boolean(
      $authStore.usuario?.permisos?.some((p) =>
        permisosAdminInfra.includes(p as PermisoCodigo),
      ),
    ),
  );

  let puedeVerBloqueos = $derived(
    Boolean(
      $authStore.usuario &&
        ([
          RolNombre.ADMIN,
          RolNombre.MANTENIMIENTO,
          RolNombre.RECEPCION,
        ].includes($authStore.usuario.rol as RolNombre) ||
          $authStore.usuario.permisos?.includes(
            PermisoCodigo.GESTIONAR_BLOQUEOS,
          )),
    ),
  );
</script>

<div class="min-h-screen flex flex-col">
  <header class="bg-slate-900 text-white border-b border-slate-800">
    <div class="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
      <a href="/" class="font-semibold tracking-tight text-base">
        AlfonCompani <span class="text-xs font-normal text-emerald-400">Mallasilla · La Paz</span>
      </a>
      <nav class="flex flex-wrap items-center gap-3 text-xs sm:text-sm">
        <a href="/espacios" class="hover:text-emerald-400 transition-colors font-medium">
          Espacios y Cotizador
        </a>
        {#if puedeGestionarInfra}
          <a
            href="/admin/infraestructura"
            class="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-emerald-300 transition-colors"
          >
            Infraestructura
          </a>
        {/if}
        {#if puedeVerBloqueos}
          <a
            href="/mantenimiento/bloqueos"
            class="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-amber-300 transition-colors"
          >
            Bloqueos
          </a>
        {/if}
        {#if $authStore.usuario}
          <a
            href="/sesion"
            class="px-2.5 py-1 rounded border border-slate-700 hover:border-emerald-400 transition-colors"
          >
            Sesión ({$authStore.usuario.rol})
          </a>
        {:else}
          <a href="/login" class="hover:text-emerald-400 transition-colors">Ingresar</a>
          <a href="/registro" class="hover:text-emerald-400 transition-colors">Registro</a>
        {/if}
      </nav>
    </div>
  </header>

  <main class="flex-1 max-w-6xl w-full mx-auto px-4 py-6">
    {@render children()}
  </main>

  <footer class="border-t border-slate-200 py-4 text-center text-xs text-slate-500">
    Complejo Privado Deportivo y de Eventos AlfonCompani · Mallasilla, La Paz (America/La_Paz · Bs)
  </footer>
</div>
