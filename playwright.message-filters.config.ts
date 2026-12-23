import { defineConfig } from '@playwright/test';
import inboxConfig from './playwright.ebay-messages.config';
export default defineConfig({ ...inboxConfig, testMatch: ['message-filter-performance.spec.ts', 'messages-volume.spec.ts', 'message-reply-status.spec.ts'] });
