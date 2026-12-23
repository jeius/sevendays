import { describe, expect, test } from 'vitest';
import {
  createPhotoViewerLoader,
  loadPhotoViewer,
  loadViewerStylesheetUrl,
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

  test('a known failure surfaces while a sibling request stays pending', async () => {
    const { loader, contentRequests, styleRequests } = controlledLoader();
    const networkError = new TypeError('Failed to fetch dynamically imported module');

    const opening = loader.loadPhotoViewer();
    expect(contentRequests).toHaveLength(1);
    expect(styleRequests).toHaveLength(1);
    contentRequests[0]?.reject(networkError);
    await expect(opening).rejects.toMatchObject({ asset: 'js', cause: networkError });
    expect(styleRequests).toHaveLength(1);

    // The pending stylesheet flight stays deduplicated and the retry only
    // reissues the failed content request.
    const retry = loader.loadPhotoViewer();
    expect(contentRequests).toHaveLength(2);
    expect(styleRequests).toHaveLength(1);
    let retrySettled = false;
    retry.then(
      () => {
        retrySettled = true;
      },
      () => {
        retrySettled = true;
      }
    );
    contentRequests[1]?.resolve(content);
    await Promise.resolve();
    expect(retrySettled).toBe(false);
    styleRequests[0]?.resolve();
    await expect(retry).resolves.toBe(content);
  });

  test('a stylesheet failure surfaces while content stays pending', async () => {
    const { loader, contentRequests, styleRequests } = controlledLoader();
    const styleError = new Error('stylesheet request failed');

    const opening = loader.loadPhotoViewer();
    styleRequests[0]?.reject(styleError);
    await expect(opening).rejects.toMatchObject({ asset: 'css', cause: styleError });
    expect(contentRequests).toHaveLength(1);

    const retry = loader.loadPhotoViewer();
    expect(contentRequests).toHaveLength(1);
    expect(styleRequests).toHaveLength(2);
    contentRequests[0]?.resolve(content);
    styleRequests[1]?.resolve();
    await expect(retry).resolves.toBe(content);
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

  test('a styles URL module failure is classified as js', async () => {
    const moduleError = new TypeError('Failed to fetch dynamically imported module');
    await expect(loadViewerStylesheetUrl(() => Promise.reject(moduleError))).rejects.toMatchObject({
      asset: 'js',
      cause: moduleError,
    });
  });

  test('an existing ViewerLoadError keeps its asset class through both flights', async () => {
    const stylesModuleError = new ViewerLoadError('js', new Error('url chunk rejected'));
    const stylesLoader = createPhotoViewerLoader({
      loadContent: () => Promise.resolve(content),
      loadStyles: () => Promise.reject(stylesModuleError),
    });
    await expect(stylesLoader.loadPhotoViewer()).rejects.toBe(stylesModuleError);

    const contentError = new ViewerLoadError('css', new Error('content flight kept css'));
    const contentLoader = createPhotoViewerLoader({
      loadContent: () => Promise.reject(contentError),
      loadStyles: () => Promise.resolve(),
    });
    await expect(contentLoader.loadPhotoViewer()).rejects.toBe(contentError);

    const syncError = new ViewerLoadError('js', new Error('sync content throw'));
    const syncLoader = createPhotoViewerLoader({
      loadContent: () => {
        throw syncError;
      },
      loadStyles: () => Promise.resolve(),
    });
    await expect(syncLoader.loadPhotoViewer()).rejects.toBe(syncError);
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
