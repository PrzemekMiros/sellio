import { defineConfig } from '@playwright/test';
import inboxConfig from './playwright.ebay-messages.config';
export default defineConfig({ ...inboxConfig, testMatch: ['message-commerce-context.spec.ts'] });
