import { afterEach, describe, expect, it, vi } from 'vitest';
import { isBackendConfigured, readBackendConfig } from './supabaseClient';

afterEach(() => vi.unstubAllEnvs());

describe('configuración del backend', () => {
  it('acepta la URL con barra final, como se copia del panel', () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://ejemplo.supabase.co/');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'sb_publishable_prueba');
    expect(readBackendConfig()?.url).toBe('https://ejemplo.supabase.co');
    expect(isBackendConfigured()).toBe(true);
  });

  it('rechaza una URL que no es de supabase.co', () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://otro-sitio.example/');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'sb_publishable_prueba');
    expect(readBackendConfig()).toBeNull();
  });
});
