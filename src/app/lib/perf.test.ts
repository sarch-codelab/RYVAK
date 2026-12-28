import { afterEach, describe, expect, it } from 'vitest';
import {
  getPerfMode,
  getResolvedPerf,
  initPerf,
  pageBudget,
  setPerfMode,
} from './perf';

afterEach(() => {
  localStorage.clear();
  setPerfMode('normal');
});

describe('perfiles de rendimiento', () => {
  it('expone máxima potencia, normal y alto rendimiento como perfiles explícitos', () => {
    setPerfMode('power');
    expect(getPerfMode()).toBe('power');
    expect(getResolvedPerf()).toBe('power');
    expect(document.documentElement.dataset.perf).toBe('power');

    setPerfMode('normal');
    expect(document.documentElement.dataset.perf).toBe('normal');

    setPerfMode('performance');
    expect(document.documentElement.dataset.perf).toBe('performance');
  });

  it('migra la preferencia equilibrada anterior a normal', () => {
    localStorage.setItem('app-perf-mode', 'balanced');
    initPerf();

    expect(getPerfMode()).toBe('normal');
    expect(localStorage.getItem('app-perf-mode')).toBe('normal');
  });

  it('solo recorta nodos en alto rendimiento', () => {
    expect(pageBudget('power', 40)).toBe(40);
    expect(pageBudget('normal', 40)).toBe(30);
    expect(pageBudget('performance', 40)).toBe(20);
  });
});
