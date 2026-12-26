// Build-resolved URL for the app-local viewer sheet. Imported from the
// dynamic viewer path so the compiled stylesheet stays out of the initial
// entry graph and SSR never links or preloads it.
import viewerStylesUrl from '../photo-viewer.css?url';

export default viewerStylesUrl;
