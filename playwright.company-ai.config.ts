import { defineConfig } from '@playwright/test';
import base from './playwright.ebay-messages.config';
export default defineConfig({ ...base, testMatch: 'company-ai-settings.spec.ts' });
