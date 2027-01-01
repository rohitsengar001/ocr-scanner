import { describe, expect, it, vi } from 'vitest';

import { parseBatchAnnotateRequest, toErrorResponse } from '../src/http';
import { createRemoteOcrClient, OcrError } from '../src/index';

const EMPTY = { textAnnotations: [], fullTextAnnotation: null, lineAnnotations: [] };
const image = Uint8Array.from({ length: 70_000 }, (_, i) => i % 256);

function setup(respond: () => Response | Promise<Response>) {
  const send = vi.fn<typeof fetch>(async () => respond());
  const client = createRemoteOcrClient({
    endpoint: 'https://example.test/ocr',
    headers: async () => ({ authorization: 'Bearer token' }),
    fetch: send,
  });
  return { client, send };
}

describe('createRemoteOcrClient', () => {
  it('sends a request that the server helpers understand', async () => {
    const { client, send } = setup(() => Response.json({ responses: [EMPTY] }));
    expect(await client.textDetection(image, { languageHints: ['en'] })).toEqual(EMPTY);

    const [url, init] = send.mock.lastCall!;
    expect(url).toBe('https://example.test/ocr');
    const headers = new Headers(init!.headers);
    expect(headers.get('authorization')).toBe('Bearer token');
    expect(headers.get('content-type')).toBe('application/json');
    const { requests } = parseBatchAnnotateRequest(JSON.parse(init!.body as string));
    expect(requests).toEqual([
      {
        image: { content: Buffer.from(image).toString('base64') },
        features: [{ type: 'TEXT_DETECTION' }],
        imageContext: { languageHints: ['en'] },
      },
    ]);
  });

  it('passes on the documents to look for, and their fields', async () => {
    const document = { type: 'pan', fields: { number: 'ABCPE1234F' }, confidence: { number: 0.9 } };
    const { client, send } = setup(() => Response.json({ responses: [{ ...EMPTY, document }] }));
    const response = await client.documentTextDetection(image, { documents: ['pan'] });
    expect(response.document).toEqual(document);
    const { requests } = parseBatchAnnotateRequest(
      JSON.parse(send.mock.lastCall![1]!.body as string),
    );
    expect(requests[0]!.imageContext).toEqual({ languageHints: [], documents: ['pan'] });
  });

  it.each([['passport'], 'pan', [1], ['pan', 'pan', 'pan', 'pan']])(
    'refuses documents %j',
    (documents) => {
      const request = {
        ...{ image: { content: 'AQID' }, features: [{ type: 'TEXT_DETECTION' }] },
        imageContext: { documents },
      };
      expect(() => parseBatchAnnotateRequest({ requests: [request] })).toThrow(
        'aadhaar, pan, voterId',
      );
    },
  );

  it('restores errors of the endpoint', async () => {
    const { client } = setup(() => {
      const { status, body } = toErrorResponse(new OcrError('RESOURCE_EXHAUSTED', 'Busy.'));
      return Response.json(body, { status });
    });
    await expect(client.textDetection(image)).rejects.toMatchObject({
      code: 'RESOURCE_EXHAUSTED',
      message: 'Busy.',
    });
  });

  it('restores errors of a single image', async () => {
    const { client } = setup(() =>
      Response.json({ responses: [{ ...EMPTY, error: { code: 3, message: 'Bad image.' } }] }),
    );
    await expect(client.textDetection(image)).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
  });

  it.each([
    [401, 'UNAUTHENTICATED'],
    [403, 'PERMISSION_DENIED'],
    [413, 'INVALID_ARGUMENT'],
    [429, 'RESOURCE_EXHAUSTED'],
    [502, 'UNAVAILABLE'],
  ])('maps a foreign HTTP %i to %s', async (status, code) => {
    const { client } = setup(() => new Response('<html>', { status }));
    await expect(client.textDetection(image)).rejects.toMatchObject({ code });
  });

  it.each([
    ['a network error', () => Promise.reject(new TypeError('failed'))],
    ['an unexpected body', () => Response.json({ hello: 'world' })],
  ])('reports %s as UNAVAILABLE', async (_name, respond) => {
    const { client } = setup(respond);
    await expect(client.textDetection(image)).rejects.toMatchObject({ code: 'UNAVAILABLE' });
  });

  it('reports cancellation', async () => {
    const { client } = setup(() => Promise.reject(new DOMException('aborted', 'AbortError')));
    await expect(
      client.textDetection(image, { signal: AbortSignal.abort() }),
    ).rejects.toMatchObject({ code: 'CANCELLED' });
  });
});

describe('parseBatchAnnotateRequest', () => {
  const features = [{ type: 'TEXT_DETECTION' }];

  it('refuses remote images', () => {
    const image = { source: { imageUri: 'http://169.254.169.254/' } };
    expect(() => parseBatchAnnotateRequest({ requests: [{ image, features }] })).toThrow(
      /not supported/,
    );
  });

  it.each([
    ['no body', undefined],
    ['a list', []],
    ['no requests', {}],
    ['a null request', { requests: [null] }],
    ['no features', { requests: [{ image: { content: 'AA==' } }] }],
    ['an empty feature', { requests: [{ image: { content: 'AA==' }, features: [{}] }] }],
    [
      'wrong hints',
      {
        requests: [{ image: { content: 'AA==' }, features, imageContext: { languageHints: 'en' } }],
      },
    ],
    ['a wrong context', { requests: [{ image: { content: 'AA==' }, features, imageContext: 1 }] }],
  ])('refuses %s', (_name, body) => {
    expect(() => parseBatchAnnotateRequest(body)).toThrow(OcrError);
  });
});

it('does not reveal unknown errors to callers', () => {
  expect(toErrorResponse(new Error('password=hunter2'))).toEqual({
    status: 500,
    body: { error: { code: 500, message: 'Text recognition failed.', status: 'INTERNAL' } },
  });
});
