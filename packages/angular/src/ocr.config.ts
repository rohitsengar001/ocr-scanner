import { InjectionToken, makeEnvironmentProviders, type EnvironmentProviders } from '@angular/core';
import type { OcrClientOptions } from '@rohitsengar001/ocr-scanner-core';

/** Sends images to an endpoint on your server through `HttpClient`. */
export interface RemoteOcrConfig {
  /** URL of an endpoint created with the NestJS or Next.js package. */
  endpoint: string;
  /** Sends cookies to other origins as well. Default: false. */
  withCredentials?: boolean;
}

/** Recognises text inside the browser. Images never leave the device. */
export interface LocalOcrConfig {
  local: OcrClientOptions;
}

export type OcrConfig = RemoteOcrConfig | LocalOcrConfig;

export const OCR_CONFIG = new InjectionToken<OcrConfig>('OCR_CONFIG');

/**
 * Configures `OcrService`.
 *
 * @example
 * bootstrapApplication(App, {
 *   providers: [provideHttpClient(), provideOcr({ endpoint: '/api/ocr' })],
 * });
 */
export function provideOcr(config: OcrConfig): EnvironmentProviders {
  return makeEnvironmentProviders([{ provide: OCR_CONFIG, useValue: config }]);
}
