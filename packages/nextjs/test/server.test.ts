// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

import { withOcr } from '../src/config';
import {
  createOcrHandler,
  getOcrClient,
  OcrError,
  type OcrClient,
  type OcrHandlerOptions,
} from '../src/server';

const EMPTY = { textAnnotations: [], fullTextAnnotation: null, lineAnnotations: [] };
const body = JSON.stringify({
  requests: [{ image: { content: 'AAAA' }, features: [{ type: 'TEXT_DETECTION' }] }],
});

const batchAnnotateImages = vi.fn<OcrClient['batchAnnotateImages']>(async () => ({
  responses: [EMPTY],
}));
const client = { batchAnnotateImages } as unknown as OcrClient;
afterEach(() => vi.clearAllMocks());

function call(options: Partial<OcrHandlerOptions> = {}, init: RequestInit = {}) {
  const handler = createOcrHandler({ client, authorize: () => true, ...options });
  return handler(
    new Request('http://localhost/api/ocr', {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body,
      ...init,
    }),
  );
}

describe('createOcrHandler', () => {
  it('answers in the format of Google Vision', async () => {
    const response = await call();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ responses: [EMPTY] });
  });

  it('checks the permission before reading the body', async () => {
    const response = await call({ authorize: async () => false }, { body: 'x'.repeat(100) });
    expect(response.status).toBe(403);
    expect(batchAnnotateImages).not.toHaveBeenCalled();
  });

  it.each([
    ['text/plain', { headers: { 'content-type': 'text/plain' } }, 415],
    ['damaged JSON', { body: '{' }, 400],
    ['an invalid request', { body: '{}' }, 400],
  ])('refuses %s', async (_name, init, status) => {
    const response = await call({}, init);
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({
      error: { code: status, status: 'INVALID_ARGUMENT' },
    });
  });

  it('refuses a large body even when its length is not announced', async () => {
    const stream = new ReadableStream({
      pull: (controller) => controller.enqueue(new TextEncoder().encode('x'.repeat(50))),
    });
    const response = await call({ maxBodyBytes: 1000 }, {
      body: stream,
      duplex: 'half',
    } as RequestInit);
    expect(response.status).toBe(413);
  });

  it('refuses a large announced length', async () => {
    const headers = { 'content-type': 'application/json', 'content-length': '5000' };
    expect((await call({ maxBodyBytes: 1000 }, { headers })).status).toBe(413);
  });

  it('maps errors without revealing details', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    batchAnnotateImages.mockRejectedValueOnce(new OcrError('INVALID_ARGUMENT', 'Too many.'));
    expect((await call()).status).toBe(400);
    batchAnnotateImages.mockRejectedValueOnce(new Error('secret detail'));
    const response = await call();
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain('secret');
    expect(log).toHaveBeenCalledOnce();
  });
});

it('shares one client per process', async () => {
  const shared = getOcrClient({ languages: ['en'] });
  expect(getOcrClient()).toBe(shared);
  await shared.close();
});

it('extends an existing Next.js configuration', () => {
  const config = withOcr({
    reactStrictMode: true,
    serverExternalPackages: ['pg', 'tesseract.js'],
    outputFileTracingIncludes: { '/**': ['./data/*'], '/other': ['./x'] },
  });
  expect(config.reactStrictMode).toBe(true);
  expect(config.serverExternalPackages).toEqual([
    'pg',
    'tesseract.js',
    '@rohitsengar001/ocr-scanner-core',
  ]);
  expect(config.outputFileTracingIncludes!['/**']).toContain('./data/*');
  expect(config.outputFileTracingIncludes!['/other']).toEqual(['./x']);
  expect(withOcr().serverExternalPackages).toContain('tesseract.js');
});
