import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/loadingManager', () => ({
  startLoading: vi.fn(() => 'tok'),
  stopLoading: vi.fn(),
}));

import { resolveApiBaseUrl } from '../services/api';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('P0 API 基址解析', () => {
  it('未配置时默认使用同源 /api', () => {
    expect(resolveApiBaseUrl(undefined)).toBe('/api');
    expect(resolveApiBaseUrl(null)).toBe('/api');
    expect(resolveApiBaseUrl({})).toBe('/api');
    expect(resolveApiBaseUrl({ VITE_API_BASE_URL: '' })).toBe('/api');
    expect(resolveApiBaseUrl({ VITE_API_BASE_URL: '   ' })).toBe('/api');
  });

  it('显式 VITE_API_BASE_URL 原样生效并去掉尾部斜杠', () => {
    expect(resolveApiBaseUrl({ VITE_API_BASE_URL: 'http://localhost:3001/api' })).toBe('http://localhost:3001/api');
    expect(resolveApiBaseUrl({ VITE_API_BASE_URL: 'http://localhost:3001/api/' })).toBe('http://localhost:3001/api');
    expect(resolveApiBaseUrl({ VITE_API_BASE_URL: 'https://writer.example.com/custom/api///' })).toBe('https://writer.example.com/custom/api');
    expect(resolveApiBaseUrl({ VITE_API_BASE_URL: '/api/' })).toBe('/api');
    expect(resolveApiBaseUrl({ VITE_API_BASE_URL: 'https://api.example.com' })).toBe('https://api.example.com');
  });

  it('不再回退到生产硬编码 host:3001/api', () => {
    const url = resolveApiBaseUrl({});
    expect(url).toBe('/api');
    expect(url).not.toMatch(/:3001/);
    expect(url.startsWith('http')).toBe(false);
  });

  it('axios 实例默认 baseURL 为同源 /api', async () => {
    vi.resetModules();
    vi.stubEnv('VITE_API_BASE_URL', '');
    const mod = await import('../services/api');
    expect((mod.default as any).defaults.baseURL).toBe('/api');
  });

});
