import type { FactoryProvider, ModuleMetadata } from '@nestjs/common';
import type { OcrClientOptions } from '@rohitsengar001/ocr-scanner-core';

export type OcrModuleOptions = OcrClientOptions;

export interface OcrModuleExtras {
  /** Makes `OcrService` available everywhere without importing the module. */
  isGlobal?: boolean;
}

export interface OcrModuleAsyncOptions
  extends
    OcrModuleExtras,
    Pick<ModuleMetadata, 'imports'>,
    Pick<FactoryProvider<OcrModuleOptions>, 'inject' | 'useFactory'> {}

/** Injection token of the resolved module options. */
export const OCR_MODULE_OPTIONS = Symbol.for('@rohitsengar001/ocr-scanner-nestjs/options');
