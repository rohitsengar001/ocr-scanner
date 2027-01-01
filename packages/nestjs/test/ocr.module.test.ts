import {
  Controller,
  Get,
  Injectable,
  Module,
  UseInterceptors,
  type CanActivate,
  type ExecutionContext,
  type INestApplication,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createOcrController,
  OcrError,
  OcrErrorInterceptor,
  OcrModule,
  OcrService,
  type OcrEngine,
  type OcrModuleOptions,
} from '../src/index';

const image = await sharp({ create: { width: 20, height: 10, channels: 3, background: '#fff' } })
  .png()
  .toBuffer();
const body = {
  requests: [
    { image: { content: image.toString('base64') }, features: [{ type: 'TEXT_DETECTION' }] },
  ],
};

function createEngine(recognize: OcrEngine['recognize'] = async () => ({ blocks: [] })) {
  return { concurrency: 1, recognize, dispose: vi.fn(async () => undefined) };
}

@Injectable()
class KeyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{ headers: Record<string, string> }>();
    return request.headers['x-key'] === 'valid';
  }
}

@Controller('custom')
@UseInterceptors(OcrErrorInterceptor)
class CustomController {
  @Get('busy')
  busy(): never {
    throw new OcrError('RESOURCE_EXHAUSTED', 'Busy.');
  }

  @Get('bug')
  bug(): never {
    throw new Error('secret detail');
  }
}

let app: INestApplication;
afterEach(() => app.close());

async function start(options: OcrModuleOptions): Promise<string> {
  const module = await Test.createTestingModule({
    imports: [OcrModule.forRoot(options)],
    controllers: [createOcrController({ guards: [KeyGuard] }), CustomController],
  }).compile();
  app = module.createNestApplication({ logger: false });
  await app.listen(0, '127.0.0.1');
  return app.getUrl();
}

function post(url: string, payload: unknown, key = 'valid', signal?: AbortSignal) {
  return fetch(`${url}/ocr`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-key': key },
    body: JSON.stringify(payload),
    ...(signal && { signal }),
  });
}

describe('createOcrController', () => {
  it('answers in the format of Google Vision', async () => {
    const response = await post(await start({ engine: createEngine() }), body);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      responses: [{ textAnnotations: [], fullTextAnnotation: null, lineAnnotations: [] }],
    });
  });

  it('applies the guards', async () => {
    const engine = createEngine(vi.fn());
    const response = await post(await start({ engine }), body, 'wrong');
    expect(response.status).toBe(403);
    expect(engine.recognize).not.toHaveBeenCalled();
  });

  it('explains invalid requests', async () => {
    const response = await post(await start({ engine: createEngine() }), { requests: 'none' });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { status: 'INVALID_ARGUMENT' } });
  });

  it('stops the engine when the caller disconnects', async () => {
    const stopped = Promise.withResolvers<undefined>();
    const started = Promise.withResolvers<undefined>();
    const engine = createEngine((_image, { signal }) => {
      started.resolve(undefined);
      return new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          stopped.resolve(undefined);
          reject(new Error('stopped'));
        });
      });
    });
    const controller = new AbortController();
    const pending = post(await start({ engine }), body, 'valid', controller.signal);
    pending.catch(() => undefined);
    await started.promise;
    controller.abort();
    await expect(pending).rejects.toThrow();
    await stopped.promise;
  });
});

describe('OcrErrorInterceptor', () => {
  it('maps OCR errors and leaves other errors to Nest', async () => {
    const url = await start({ engine: createEngine() });
    const busy = await fetch(`${url}/custom/busy`);
    expect(busy.status).toBe(429);
    expect(await busy.json()).toEqual({
      error: { code: 429, message: 'Busy.', status: 'RESOURCE_EXHAUSTED' },
    });
    const bug = await fetch(`${url}/custom/bug`);
    expect(bug.status).toBe(500);
    expect(await bug.text()).not.toContain('secret');
  });
});

describe('OcrModule', () => {
  it('disposes the engine when the application closes', async () => {
    const engine = createEngine();
    await start({ engine });
    await app.close();
    expect(engine.dispose).toHaveBeenCalled();
  });

  it('can be configured asynchronously', async () => {
    const engine = createEngine();
    @Module({ providers: [{ provide: 'ENGINE', useValue: engine }], exports: ['ENGINE'] })
    class SettingsModule {}

    const module = await Test.createTestingModule({
      imports: [
        OcrModule.forRootAsync({
          isGlobal: true,
          imports: [SettingsModule],
          inject: ['ENGINE'],
          useFactory: (value: OcrEngine) => ({ engine: value }),
        }),
      ],
    }).compile();
    app = module.createNestApplication({ logger: false });
    const service = app.get(OcrService);
    expect(await service.documentTextDetection(image)).toMatchObject({ textAnnotations: [] });
    expect(await service.textDetection(image)).toMatchObject({ textAnnotations: [] });
  });
});
