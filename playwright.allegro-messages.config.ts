import { defineConfig } from '@playwright/test';
import inboxConfig from './playwright.ebay-messages.config';

export default defineConfig({ ...inboxConfig, testMatch: ['mail-channel.spec.ts', 'messages-volume.spec.ts', 'ebay-messages.spec.ts'] });
