import '@testing-library/jest-dom/vitest';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

// Serve the committed validated data files in jsdom tests without network access.
globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const marker = '/data/';
  const index = url.indexOf(marker);
  if (index === -1) {
    return { ok: false, status: 404, json: async () => ({}) } as Response;
  }
  const relative = decodeURIComponent(url.slice(index + marker.length).split('?')[0]);
  try {
    const filePath = resolve(process.cwd(), 'public', 'data', relative);
    const text = await readFile(filePath, 'utf8');
    return {
      ok: true,
      status: 200,
      json: async () => JSON.parse(text),
    } as Response;
  } catch {
    return {
      ok: false,
      status: 404,
      json: async () => ({ error: 'not found' }),
    } as Response;
  }
}) as unknown as typeof fetch;

vi.mock('vega-embed', () => ({
  default: vi.fn(async (element: HTMLElement) => {
    element.innerHTML =
      '<svg role="img" aria-label="Chart placeholder" width="320" height="160"></svg>';
    return {
      view: {
        finalize: () => undefined,
        addEventListener: () => undefined,
      },
    };
  }),
}));

if (!URL.createObjectURL) {
  URL.createObjectURL = () => 'blob:test';
}
if (!URL.revokeObjectURL) {
  URL.revokeObjectURL = () => undefined;
}

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});
