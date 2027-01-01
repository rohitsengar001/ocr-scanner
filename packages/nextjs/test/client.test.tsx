import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import type { AnnotateImageResponse, OcrClient } from '@rohitsengar001/ocr-scanner-core';

import { useOcr } from '../src/client';

const RESULT = {
  textAnnotations: [],
  fullTextAnnotation: null,
  lineAnnotations: [],
} satisfies AnnotateImageResponse;
const image = Uint8Array.from([1]);

function createClient(annotateImage: OcrClient['annotateImage']): OcrClient {
  return { annotateImage } as unknown as OcrClient;
}

it('tracks a successful scan', async () => {
  const annotateImage = vi.fn(async () => RESULT);
  const { result } = renderHook(() =>
    useOcr({ client: createClient(annotateImage), languageHints: ['en'] }),
  );
  expect(result.current.status).toBe('idle');
  let running: Promise<unknown>;
  act(() => {
    running = result.current.scan(image);
  });
  expect(result.current.status).toBe('loading');
  await act(async () => {
    expect(await running).toBe(RESULT);
  });
  expect(result.current).toMatchObject({ status: 'success', data: RESULT });
  expect(annotateImage).toHaveBeenCalledWith(
    expect.objectContaining({ imageContext: { languageHints: ['en'] } }),
    expect.anything(),
  );
  act(() => result.current.reset());
  expect(result.current.status).toBe('idle');
});

it('asks for the fields of documents', async () => {
  const annotateImage = vi.fn(async () => RESULT);
  const { result } = renderHook(() =>
    useOcr({ client: createClient(annotateImage), documents: ['aadhaar', 'pan'] }),
  );
  await act(() => result.current.scan(image));
  expect(annotateImage).toHaveBeenCalledWith(
    expect.objectContaining({ imageContext: { documents: ['aadhaar', 'pan'] } }),
    expect.anything(),
  );
});

it('posts to /api/ocr by default', async () => {
  const send = vi.fn<typeof fetch>(async () => Response.json({ responses: [RESULT] }));
  const { result } = renderHook(() => useOcr({ fetch: send }));
  await act(() => result.current.scan(image));
  expect(send.mock.lastCall![0]).toBe('/api/ocr');
  expect(result.current.status).toBe('success');
});

it('reports failures', async () => {
  const { result } = renderHook(() =>
    useOcr({ client: createClient(() => Promise.reject(new Error('boom'))) }),
  );
  await act(() => result.current.scan(image));
  expect(result.current).toMatchObject({ status: 'error', error: { code: 'INTERNAL' } });
});

it('ignores a scan that was replaced or whose component is gone', async () => {
  const signals: AbortSignal[] = [];
  const resolvers: ((value: AnnotateImageResponse) => void)[] = [];
  const client = createClient((_request, options) => {
    signals.push(options!.signal!);
    return new Promise((resolve) => resolvers.push(resolve));
  });
  const { result, unmount } = renderHook(() => useOcr({ client }));
  let first: Promise<unknown>;
  act(() => {
    first = result.current.scan(image);
  });
  act(() => void result.current.scan(image));
  expect(signals.map((signal) => signal.aborted)).toEqual([true, false]);
  await act(async () => {
    resolvers[0]!(RESULT);
    expect(await first).toBeUndefined();
  });
  expect(result.current.status).toBe('loading');
  unmount();
  expect(signals[1]!.aborted).toBe(true);
});
