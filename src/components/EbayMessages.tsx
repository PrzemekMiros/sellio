import type { ComponentProps } from 'react';
import AllegroMessages from './AllegroMessages';

// Keep the same interface, translation controls and AI composer as the shared inbox.
export default function EbayMessages(props: Omit<ComponentProps<typeof AllegroMessages>, 'marketplace' | 'initialPreview'>) {
  return <AllegroMessages {...props} marketplace="ebay" />;
}
