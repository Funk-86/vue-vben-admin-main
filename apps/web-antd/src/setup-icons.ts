/**
 * Offline Lucide icons - avoid runtime requests to api.iconify.design / unisvg.com
 */
import { addAPIProvider, addCollection } from '@vben/icons';

import lucideIcons from '@iconify/json/json/lucide.json';

export function setupIcons() {
  // Empty resources: never hit online Iconify/unisvg CDN
  addAPIProvider('', {
    resources: [],
  });
  addCollection(lucideIcons as Parameters<typeof addCollection>[0]);
}
