import { expect, type Page } from '@playwright/test';

export async function confirmListingSettings(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Ustawienia wystawiania' });
  await expect(dialog).toBeVisible();
  await expect(page.locator('[data-allegro-listing] [data-editor]')).toBeHidden();
  await dialog.getByRole('button', { name: 'Przejdź do formularza wystawiania' }).click();
  await expect(dialog).toBeHidden();
}
