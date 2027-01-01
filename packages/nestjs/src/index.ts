export * from '@rohitsengar001/ocr-scanner-core';
export {
  createSharpPreprocessor,
  type SharpPreprocessorOptions,
} from '@rohitsengar001/ocr-scanner-core/preprocess/sharp';
export { OcrErrorInterceptor } from './ocr-error.interceptor';
export {
  createOcrController,
  type OcrControllerContract,
  type OcrControllerOptions,
} from './ocr.controller';
export { OcrModule } from './ocr.module';
export {
  OCR_MODULE_OPTIONS,
  type OcrModuleAsyncOptions,
  type OcrModuleExtras,
  type OcrModuleOptions,
} from './ocr.options';
export { OcrService } from './ocr.service';
