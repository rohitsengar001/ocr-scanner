'use client';

import {
  createRemoteOcrClient,
  isOcrError,
  OcrError,
  type AnnotateImageResponse,
  type DocumentType,
  type FeatureType,
  type FetchTransportOptions,
  type ImageContent,
  type OcrClient,
} from '@rohitsengar001/ocr-scanner-core';
import { useCallback, useEffect, useRef, useState } from 'react';

export type OcrStatus = 'idle' | 'loading' | 'success' | 'error';

export interface UseOcrOptions extends Partial<FetchTransportOptions> {
  /** Replaces the endpoint, for example to recognise text in the browser. */
  client?: OcrClient;
  /** Default: `DOCUMENT_TEXT_DETECTION`. */
  feature?: FeatureType;
  languageHints?: readonly string[];
  /** Documents whose fields are returned as `data.document`. */
  documents?: readonly DocumentType[];
}

export interface OcrState {
  status: OcrStatus;
  data: AnnotateImageResponse | undefined;
  error: OcrError | undefined;
}

export interface UseOcrResult extends OcrState {
  /**
   * Recognises an image and cancels the scan before it. Never rejects: it
   * resolves with `undefined` when the scan failed or was cancelled.
   */
  scan: (image: ImageContent) => Promise<AnnotateImageResponse | undefined>;
  /** Cancels a running scan and clears the result. */
  reset: () => void;
}

const IDLE: OcrState = { status: 'idle', data: undefined, error: undefined };

/** Default route, matching `app/api/ocr/route.ts`. */
const DEFAULT_ENDPOINT = '/api/ocr';

/**
 * Scans images and tracks the progress.
 *
 * @example
 * const { status, data, error, scan } = useOcr();
 * <input type="file" onChange={(e) => e.target.files?.[0] && scan(e.target.files[0])} />
 */
export function useOcr(options: UseOcrOptions = {}): UseOcrResult {
  const [state, setState] = useState<OcrState>(IDLE);
  const running = useRef<AbortController | undefined>(undefined);

  // Keeps `scan` stable even when callers pass a new object on every render.
  const latestOptions = useRef(options);
  useEffect(() => {
    latestOptions.current = options;
  });
  useEffect(() => () => running.current?.abort(), []);

  const scan = useCallback(async (image: ImageContent) => {
    running.current?.abort();
    const controller = new AbortController();
    running.current = controller;
    setState({ ...IDLE, status: 'loading' });

    const { client, feature, languageHints, documents, ...transport } = latestOptions.current;
    try {
      const ocr = client ?? createRemoteOcrClient({ endpoint: DEFAULT_ENDPOINT, ...transport });
      const data = await ocr.annotateImage(
        {
          image: { content: image },
          features: [{ type: feature ?? 'DOCUMENT_TEXT_DETECTION' }],
          ...((languageHints ?? documents) && {
            imageContext: {
              ...(languageHints && { languageHints }),
              ...(documents && { documents }),
            },
          }),
        },
        { signal: controller.signal },
      );
      if (controller.signal.aborted) return undefined;
      setState({ status: 'success', data, error: undefined });
      return data;
    } catch (cause) {
      if (controller.signal.aborted) return undefined;
      const error = isOcrError(cause)
        ? cause
        : new OcrError('INTERNAL', 'Text recognition failed.', { cause });
      setState({ status: 'error', data: undefined, error });
      return undefined;
    }
  }, []);

  const reset = useCallback(() => {
    running.current?.abort();
    setState(IDLE);
  }, []);

  return { ...state, scan, reset };
}
