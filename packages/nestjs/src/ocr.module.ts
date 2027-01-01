import { Module, type DynamicModule, type Provider } from '@nestjs/common';

import {
  OCR_MODULE_OPTIONS,
  type OcrModuleAsyncOptions,
  type OcrModuleExtras,
  type OcrModuleOptions,
} from './ocr.options';
import { OcrService } from './ocr.service';

function createModule(optionsProvider: Provider, extras: Partial<DynamicModule>): DynamicModule {
  return {
    module: OcrModule,
    providers: [optionsProvider, OcrService],
    exports: [OcrService],
    ...extras,
  };
}

/** Registers `OcrService`. */
@Module({})
export class OcrModule {
  /** Registers the module with fixed options. */
  static forRoot(options: OcrModuleOptions & OcrModuleExtras = {}): DynamicModule {
    const { isGlobal = false, ...clientOptions } = options;
    return createModule(
      { provide: OCR_MODULE_OPTIONS, useValue: clientOptions },
      { global: isGlobal },
    );
  }

  /** Registers the module with options from other providers, such as a config service. */
  static forRootAsync(options: OcrModuleAsyncOptions): DynamicModule {
    const { isGlobal = false, imports = [], inject = [], useFactory } = options;
    return createModule(
      { provide: OCR_MODULE_OPTIONS, inject, useFactory },
      { global: isGlobal, imports },
    );
  }
}
