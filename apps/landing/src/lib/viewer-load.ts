// Type-only: the shared loader namespace is erased at runtime, so this module
// stays out of the viewer's YARL/plugin runtime graph.
export type PhotoViewerContentModule = typeof import('../components/PhotoViewerContent');

export type ViewerAsset = 'js' | 'css';

export class ViewerLoadError extends Error {
  readonly asset: ViewerAsset;
  override readonly cause: unknown;

  constructor(asset: ViewerAsset, cause: unknown) {
    super(`Photo viewer ${asset} failed to load`);
    this.name = 'ViewerLoadError';
    this.asset = asset;
    this.cause = cause;
  }
}

function asViewerLoadError(asset: ViewerAsset, error: unknown): ViewerLoadError {
  return error instanceof ViewerLoadError ? error : new ViewerLoadError(asset, error);
}

// The sheet URL lives in its own dynamic module so Vite compiles and emits
// the app-local CSS as a build-resolved URL. A failure to fetch that module
// is a JavaScript failure (it is a rejected module import, cached by browsers
// that predate retriable module loading), not a stylesheet failure: preserve
// that asset class so an explicit retry can offer the user-only Reload page.
export async function loadViewerStylesheetUrl(
  importUrl: () => Promise<{ default: string }> = () => import('./viewer-styles-url')
): Promise<string> {
  try {
    const { default: stylesheetUrl } = await importUrl();
    return stylesheetUrl;
  } catch (error) {
    throw asViewerLoadError('js', error);
  }
}

export interface PhotoViewerLoaderDeps {
  loadContent: () => Promise<PhotoViewerContentModule>;
  loadStyles: () => Promise<void>;
}

export interface PhotoViewerLoader {
  warmPhotoViewer(): void;
  loadPhotoViewer(): Promise<PhotoViewerContentModule>;
}

function loadStylesheet(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof document === 'undefined') {
      reject(new Error(`photo viewer stylesheet requires a document: ${url}`));
      return;
    }
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = url;
    link.dataset.photoViewerStyles = 'true';
    const cleanup = () => {
      link.removeEventListener('load', onLoad);
      link.removeEventListener('error', onError);
    };
    const onLoad = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      link.remove();
      reject(new Error(`photo viewer stylesheet failed: ${url}`));
    };
    link.addEventListener('load', onLoad);
    link.addEventListener('error', onError);
    document.head.appendChild(link);
  });
}

export function createPhotoViewerLoader(deps: PhotoViewerLoaderDeps): PhotoViewerLoader {
  let content: PhotoViewerContentModule | null = null;
  let stylesReady = false;
  let contentFlight: Promise<PhotoViewerContentModule> | null = null;
  let stylesFlight: Promise<void> | null = null;

  const ensureContent = (): Promise<PhotoViewerContentModule> => {
    if (content) return Promise.resolve(content);
    if (contentFlight) return contentFlight;
    let raw: Promise<PhotoViewerContentModule>;
    try {
      raw = deps.loadContent();
    } catch (error) {
      const failed = Promise.reject(asViewerLoadError('js', error));
      failed.catch(() => {});
      return failed;
    }
    const attempt = raw.then(
      (module) => {
        content = module;
        contentFlight = null;
        return module;
      },
      (error) => {
        contentFlight = null;
        throw asViewerLoadError('js', error);
      }
    );
    // A warm-only failure must stay silent until an explicit activation.
    attempt.catch(() => {});
    contentFlight = attempt;
    return attempt;
  };

  const ensureStyles = (): Promise<void> => {
    if (stylesReady) return Promise.resolve();
    if (stylesFlight) return stylesFlight;
    let raw: Promise<void>;
    try {
      raw = deps.loadStyles();
    } catch (error) {
      const failed = Promise.reject(asViewerLoadError('css', error));
      failed.catch(() => {});
      return failed;
    }
    const attempt = raw.then(
      () => {
        stylesReady = true;
        stylesFlight = null;
      },
      (error) => {
        stylesFlight = null;
        throw asViewerLoadError('css', error);
      }
    );
    attempt.catch(() => {});
    stylesFlight = attempt;
    return attempt;
  };

  const warmPhotoViewer = (): void => {
    if (!content) ensureContent().catch(() => {});
    if (!stylesReady) ensureStyles().catch(() => {});
  };

  const loadPhotoViewer = (): Promise<PhotoViewerContentModule> => {
    const contentPromise = ensureContent();
    const stylesPromise = ensureStyles();
    return new Promise((resolve, reject) => {
      let contentModule: PhotoViewerContentModule | null = null;
      let stylesReadyNow = false;
      let settled = false;
      const fail = (error: unknown) => {
        if (settled) return;
        settled = true;
        reject(error);
      };
      contentPromise.then((module) => {
        if (settled) return;
        contentModule = module;
        if (stylesReadyNow) {
          settled = true;
          resolve(module);
        }
      }, fail);
      stylesPromise.then(() => {
        if (settled) return;
        stylesReadyNow = true;
        if (contentModule) {
          settled = true;
          resolve(contentModule);
        }
      }, fail);
    });
  };

  return { warmPhotoViewer, loadPhotoViewer };
}

const defaultLoader = createPhotoViewerLoader({
  loadContent: () => import('../components/PhotoViewerContent'),
  loadStyles: async () => {
    const stylesheetUrl = await loadViewerStylesheetUrl();
    await loadStylesheet(stylesheetUrl);
  },
});

export function warmPhotoViewer(): void {
  defaultLoader.warmPhotoViewer();
}

export function loadPhotoViewer(): Promise<PhotoViewerContentModule> {
  return defaultLoader.loadPhotoViewer();
}
