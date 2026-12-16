<script lang="ts">
  import '../app.css';
  import { authStore } from '$lib/stores/auth';
  import type { Snippet } from 'svelte';

  let { children }: { children: Snippet } = $props();
</script>

<div class="min-h-screen flex flex-col">
  <header class="bg-slate-900 text-white border-b border-slate-800">
    <div class="max-w-4xl mx-auto px-4 py-3 flex items-center justify-between gap-4">
      <a href="/" class="font-semibold tracking-tight text-base">
        AlfonCompani <span class="text-xs font-normal text-slate-400">Sprint 1</span>
      </a>
      <nav class="flex items-center gap-3 text-sm">
        <a href="/login" class="hover:text-emerald-400 transition-colors">Ingresar</a>
        <a href="/registro" class="hover:text-emerald-400 transition-colors">Registro</a>
        <a href="/sesion" class="hover:text-emerald-400 transition-colors">
          Sesión{$authStore.usuario ? ` (${$authStore.usuario.rol})` : ''}
        </a>
      </nav>
    </div>
  </header>

  <main class="flex-1 max-w-4xl w-full mx-auto px-4 py-6">
    {@render children()}
  </main>

  <footer class="border-t border-slate-200 py-4 text-center text-xs text-slate-500">
    Complejo Privado Deportivo y de Eventos AlfonCompani · Mallasilla, La Paz (America/La_Paz · Bs)
  </footer>
</div>
