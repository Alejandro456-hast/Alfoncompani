<script lang="ts">
  import { authStore } from '$lib/stores/auth';
</script>

<section class="bg-white border border-slate-200 rounded-lg p-6 shadow-sm space-y-4">
  <h1 class="text-xl font-bold text-slate-900">
    Plataforma Integral AlfonCompani — Base Sprint 1
  </h1>
  <p class="text-sm text-slate-600">
    Vista funcional mínima para validar autenticación JWT, control de acceso basado en roles y
    permisos (RBAC) y consulta de auditoría inmutable.
  </p>

  <div class="flex flex-wrap gap-3 pt-2">
    <a
      href="/login"
      class="px-4 py-2 rounded-md bg-slate-900 text-white text-sm font-medium hover:bg-slate-800"
    >
      Ir a Iniciar Sesión
    </a>
    <a
      href="/registro"
      class="px-4 py-2 rounded-md border border-slate-300 text-slate-800 text-sm font-medium hover:bg-slate-100"
    >
      Registrar Cliente
    </a>
    {#if $authStore.token}
      <a
        href="/sesion"
        class="px-4 py-2 rounded-md bg-emerald-700 text-white text-sm font-medium hover:bg-emerald-800"
      >
        Ver Sesión Activa ({$authStore.usuario?.rol ?? 'Autenticado'})
      </a>
    {/if}
  </div>
</section>
