import { describe, expect, test } from 'vitest';
import {
  createPhotoViewerLoader,
  loadPhotoViewer,
  type PhotoViewerContentModule,
  ViewerLoadError,
  warmPhotoViewer,
} from './viewer-load';

interface ControlledRequest<T> {
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}

const content = { PhotoViewerContent: () => null } as unknown as PhotoViewerContentModule;

function controlledLoader() {
  const contentRequests: ControlledRequest<PhotoViewerContentModule>[] = [];
  const styleRequests: ControlledRequest<void>[] = [];
  const loader = createPhotoViewerLoader({
    loadContent: () =>
      new Promise<PhotoViewerContentModule>((resolve, reject) => {
        contentRequests.push({ resolve, reject });
      }),
    loadStyles: () =>
      new Promise<void>((resolve, reject) => {
        styleRequests.push({ resolve, reject });
      }),
  });
  return { loader, contentRequests, styleRequests };
}

describe('the viewer loader lifecycle', () => {
  test('warm then activate shares one flight', async () => {
    const { loader, contentRequests, styleRequests } = controlledLoader();

    loader.warmPhotoViewer();
    expect(contentRequests).toHaveLength(1);
    expect(styleRequests).toHaveLength(1);

    const opening = loader.loadPhotoViewer();
    const secondOpening = loader.loadPhotoViewer();
    expect(contentRequests).toHaveLength(1);
    expect(styleRequests).toHaveLength(1);

    contentRequests[0]?.resolve(content);
    styleRequests[0]?.resolve();
    await expect(opening).resolves.toBe(content);
    await expect(secondOpening).resolves.toBe(content);

    expect(contentRequests).toHaveLength(1);
    expect(styleRequests).toHaveLength(1);
  });

  test('rejection is retryable', async () => {
    const { loader, contentRequests, styleRequests } = controlledLoader();
    const networkError = new TypeError('Failed to fetch dynamically imported module');

    loader.warmPhotoViewer();
    const opening = loader.loadPhotoViewer();
    expect(contentRequests).toHaveLength(1);

    styleRequests[0]?.resolve();
    contentRequests[0]?.reject(networkError);
    await expect(opening).rejects.toMatchObject({ asset: 'js', cause: networkError });
    await expect(opening).rejects.toBeInstanceOf(ViewerLoadError);

    const retry = loader.loadPhotoViewer();
    expect(contentRequests).toHaveLength(2);
    expect(styleRequests).toHaveLength(1);
    contentRequests[1]?.resolve(content);
    await expect(retry).resolves.toBe(content);

    expect(contentRequests).toHaveLength(2);
    expect(styleRequests).toHaveLength(1);
  });

  test('successful reopen reuses assets', async () => {
    const { loader, contentRequests, styleRequests } = controlledLoader();

    const opening = loader.loadPhotoViewer();
    contentRequests[0]?.resolve(content);
    styleRequests[0]?.resolve();
    await expect(opening).resolves.toBe(content);

    await expect(loader.loadPhotoViewer()).resolves.toBe(content);
    await expect(loader.loadPhotoViewer()).resolves.toBe(content);
    expect(contentRequests).toHaveLength(1);
    expect(styleRequests).toHaveLength(1);
  });

  test('a stylesheet rejection is classified separately and retried without reimporting js', async () => {
    const { loader, contentRequests, styleRequests } = controlledLoader();
    const styleError = new Error('stylesheet request failed');

    const opening = loader.loadPhotoViewer();
    contentRequests[0]?.resolve(content);
    styleRequests[0]?.reject(styleError);
    await expect(opening).rejects.toMatchObject({ asset: 'css', cause: styleError });

    const retry = loader.loadPhotoViewer();
    expect(contentRequests).toHaveLength(1);
    expect(styleRequests).toHaveLength(2);
    styleRequests[1]?.resolve();
    await expect(retry).resolves.toBe(content);
  });

  test('a failed warmup does not poison the next activation', async () => {
    const { loader, contentRequests, styleRequests } = controlledLoader();
    const networkError = new Error('offline during warmup');

    loader.warmPhotoViewer();
    styleRequests[0]?.resolve();
    contentRequests[0]?.reject(networkError);
    await Promise.resolve();
    await Promise.resolve();

    const opening = loader.loadPhotoViewer();
    expect(contentRequests).toHaveLength(2);
    expect(styleRequests).toHaveLength(1);
    contentRequests[1]?.resolve(content);
    await expect(opening).resolves.toBe(content);
  });
});

describe('the viewer loader singleton', () => {
  test('exports the production warm and load entry points', () => {
    expect(typeof warmPhotoViewer).toBe('function');
    expect(typeof loadPhotoViewer).toBe('function');
  });
});
