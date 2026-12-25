import { createRoot } from 'react-dom/client';
import ProductEditorBody from './ProductEditorBody';
import ProductSaveModal from './ProductSaveModal';

export { sanitizeProductHtml } from '../../lib/sanitize-product-html';

export function mountEditor(container: HTMLElement) {
  return new Promise<void>(resolve => {
    window.addEventListener('product-editor:ready', () => resolve(), { once: true });
    createRoot(container).render(<><ProductEditorBody /><ProductSaveModal /></>);
  });
}
