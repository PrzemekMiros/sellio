import { defineConfig } from '@playwright/test';
import base from './playwright.ebay-messages.config';
export default defineConfig({ ...base, testMatch: ['polkurier.spec.ts', 'polkurier-admin.pw.ts'] });
