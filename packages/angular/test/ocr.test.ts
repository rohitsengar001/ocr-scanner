import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, type EnvironmentProviders, type Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { OcrFileInputDirective, OcrService, provideOcr } from '@rohitsengar001/ocr-scanner-angular';

const RESULT = { textAnnotations: [], fullTextAnnotation: null, lineAnnotations: [] };
const image = Uint8Array.from([1, 2, 3]);

function setup(...providers: (Provider | EnvironmentProviders)[]): void {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideOcr({ endpoint: '/ocr' }),
      ...providers,
    ],
  });
}

/** Images are encoded asynchronously before the request is sent. */
function nextRequest() {
  return vi.waitFor(() => TestBed.inject(HttpTestingController).expectOne('/ocr'));
}

describe('OcrService', () => {
  it('posts images through HttpClient', async () => {
    setup();
    const result = firstValueFrom(TestBed.inject(OcrService).documentTextDetection(image));
    const { request, flush } = await nextRequest().then((test) => ({
      request: test.request,
      flush: test.flush.bind(test),
    }));
    expect(request.body).toEqual({
      requests: [{ image: { content: 'AQID' }, features: [{ type: 'DOCUMENT_TEXT_DETECTION' }] }],
    });
    flush({ responses: [RESULT] });
    expect(await result).toEqual(RESULT);
  });

  it('turns HTTP errors into an OcrError', async () => {
    setup();
    const result = firstValueFrom(TestBed.inject(OcrService).textDetection(image));
    const assertion = expect(result).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    (await nextRequest()).flush('', new HttpErrorResponse({ status: 401, statusText: 'No' }));
    await assertion;
  });

  it('cancels the request on unsubscribe', async () => {
    setup();
    const subscription = TestBed.inject(OcrService).textDetection(image).subscribe();
    const request = await nextRequest();
    subscription.unsubscribe();
    expect(request.cancelled).toBe(true);
  });
});

describe('OcrService in the browser', () => {
  const recognize = vi.fn(async () => ({ blocks: [] }));
  const dispose = vi.fn(async () => undefined);
  const local = provideOcr({
    local: { engine: { concurrency: 1, recognize, dispose }, preprocessor: false },
  });
  const png = Uint8Array.from(
    atob(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    ),
    (char) => char.charCodeAt(0),
  );

  it('loads the engine once, and closes it with the app', async () => {
    setup(local);
    const service = TestBed.inject(OcrService);
    const scans = [service.textDetection(png), service.textDetection(png)];
    const results = await Promise.all(scans.map((scan) => firstValueFrom(scan)));
    expect(results.map(({ textAnnotations }) => textAnnotations)).toEqual([[], []]);
    expect(recognize).toHaveBeenCalledTimes(2);
    TestBed.resetTestingModule();
    await vi.waitFor(() => expect(dispose).toHaveBeenCalledOnce());
  });

  it('does not start a scan that was cancelled while the engine was loading', async () => {
    recognize.mockClear();
    setup(local);
    const service = TestBed.inject(OcrService);
    service.textDetection(png).subscribe().unsubscribe();
    await firstValueFrom(service.textDetection(png));
    expect(recognize).toHaveBeenCalledOnce();
  });
});

describe('OcrFileInputDirective', () => {
  @Component({
    imports: [OcrFileInputDirective],
    template: `
      <input
        type="file"
        ocrFileInput
        [documents]="['pan']"
        #ocr="ocrFileInput"
        (scanned)="results.push($event)"
        (scanFailed)="errors.push($event)"
      />
      <p>{{ ocr.scanning() ? 'busy' : 'ready' }}</p>
    `,
  })
  class HostComponent {
    readonly results: unknown[] = [];
    readonly errors: unknown[] = [];
  }

  async function pickFile() {
    setup();
    const fixture = TestBed.createComponent(HostComponent);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const input = element.querySelector('input')!;
    Object.defineProperty(input, 'files', { value: [new Blob([image])] });
    input.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    return { fixture, status: () => element.querySelector('p')!.textContent };
  }

  it('scans the picked file and reports the progress', async () => {
    const { fixture, status } = await pickFile();
    expect(status()).toBe('busy');
    const scan = await nextRequest();
    expect(scan.request.body).toMatchObject({
      requests: [{ imageContext: { documents: ['pan'] } }],
    });
    scan.flush({ responses: [RESULT] });
    await vi.waitFor(() => expect(fixture.componentInstance.results).toEqual([RESULT]));
    await fixture.whenStable();
    expect(status()).toBe('ready');
  });

  it('reports failures', async () => {
    const { fixture } = await pickFile();
    (await nextRequest()).flush('', new HttpErrorResponse({ status: 503, statusText: 'No' }));
    await vi.waitFor(() => expect(fixture.componentInstance.errors).toHaveLength(1));
  });
});
