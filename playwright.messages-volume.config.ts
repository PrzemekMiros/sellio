import { defineConfig } from '@playwright/test';
import config from './playwright.ebay-messages.config';

export default defineConfig(config, { testMatch: ['messages-volume.spec.ts', 'message-reply-status.spec.ts'] });
