import { normalizeParameters, type AllegroParameter, type AllegroParameterDefinition } from './allegro-parameters.ts';
import { normalizeAllegroTemplate, type AllegroTemplate } from './allegro-templates.ts';
/** Preparation data, never a claim that Allegro has accepted an offer. */
export type AllegroDraft = {
  productId: string; title: string; price: string; quantity: number | null;
  categoryId: string; ean: string; description: string; images: string[];
  condition: string; shippingRatesId: string; returnPolicyId: string;
  warrantyId: string; handlingTime: string; updatedAt?: string;
  allegroProductId?: string;
  parameters?: AllegroParameter[];
  parameterCategoryId?: string;
  sku?: string;
  safetyInformation?: string;
  responsibleProducerName?: string;
  responsiblePersonId?: string;
  manufacturer?: string;
  manufacturerCode?: string;
  offerTemplate?: AllegroTemplate | null;
  additionalDescriptions?: Record<string, string>;
  shortDescription?: string;
};
export function normalizeDraft(value: unknown): AllegroDraft {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Nieprawidłowy szkic.');
  const input = value as Record<string, unknown>;
  const text = (key: string, max: number) => {
    if (typeof input[key] !== 'string' || (input[key] as string).length > max) throw new Error(`Nieprawidłowe pole: ${key}.`);
    return (input[key] as string).trim();
  };
  const productId = text('productId', 100);
  if (!/^(?:[\w-]+|\d{1,12}:\d{1,12})$/.test(productId)) throw new Error('Nieprawidłowy identyfikator produktu.');
  const price = text('price', 30).replace(',', '.');
  if (price && (!/^\d+(\.\d{1,2})?$/.test(price) || Number(price) > 999999999)) throw new Error('Cena musi być liczbą nieujemną z maksymalnie dwoma miejscami po przecinku.');
  const quantity = input.quantity;
  if (quantity !== null && (typeof quantity !== 'number' || !Number.isSafeInteger(quantity) || quantity < 0)) throw new Error('Ilość musi być liczbą całkowitą nie mniejszą od zera.');
  if (!Array.isArray(input.images) || input.images.length > 16 || input.images.some(item => typeof item !== 'string' || item.length > 2000 || !/^https:\/\//i.test(item))) throw new Error('Podaj maksymalnie 16 adresów zdjęć HTTPS.');
  const categoryId = text('categoryId', 30);
  if (categoryId && !/^\d+$/.test(categoryId)) throw new Error('ID kategorii powinno zawierać tylko cyfry.');
  const parameters = normalizeParameters(input.parameters);
  const parameterCategoryId = input.parameterCategoryId === undefined ? '' : text('parameterCategoryId', 30);
  if (parameters.length && parameterCategoryId !== categoryId) throw new Error('Pobierz parametry dla aktualnej kategorii Allegro.');
  const condition = text('condition', 30);
  const allegroProductId = input.allegroProductId === undefined ? '' : text('allegroProductId', 100);
  if (allegroProductId && !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(allegroProductId)) throw new Error('Nieprawidłowy identyfikator produktu Allegro.');
  if (!['', 'new', 'used', 'refurbished'].includes(condition)) throw new Error('Nieprawidłowy stan produktu.');
  const sku = input.sku === undefined ? '' : text('sku', 100);
  const manufacturer = input.manufacturer === undefined ? '' : text('manufacturer', 200);
  const manufacturerCode = input.manufacturerCode === undefined ? '' : text('manufacturerCode', 200);
  const offerTemplate = input.offerTemplate == null ? null : normalizeAllegroTemplate(input.offerTemplate);
  const safetyInformation = input.safetyInformation === undefined ? '' : text('safetyInformation', 5000);
  const responsibleProducerName = input.responsibleProducerName === undefined ? '' : text('responsibleProducerName', 100);
  const responsiblePersonId = input.responsiblePersonId === undefined ? '' : text('responsiblePersonId', 100);
  if (responsiblePersonId && !/^[\w-]+$/.test(responsiblePersonId)) throw new Error('Nieprawidłowy identyfikator osoby odpowiedzialnej.');
  if (responsibleProducerName.length > 50) throw new Error('Producent odpowiedzialny (GPSR): maksymalnie 50 znaków. Podaj nazwę danych producenta zapisaną na koncie Allegro.');
  return { safetyInformation, responsibleProducerName, productId, sku, manufacturer, manufacturerCode, offerTemplate, allegroProductId, parameters, parameterCategoryId, title: text('title', 200), price, quantity: quantity as number | null, categoryId,
    ean: text('ean', 50), description: text('description', 50000), images: input.images as string[], condition,
    ...(responsiblePersonId ? { responsiblePersonId } : {}),
    shippingRatesId: text('shippingRatesId', 100), returnPolicyId: text('returnPolicyId', 100), warrantyId: text('warrantyId', 100), handlingTime: text('handlingTime', 30) };
}
export function draftIssues(draft: AllegroDraft): string[] {
  const issues: string[] = [];
  if (!draft.title.trim()) issues.push('tytuł');
  if (!(Number(draft.price) > 0)) issues.push('cena');
  if (!(draft.quantity !== null && draft.quantity > 0)) issues.push('ilość');
  if (!draft.categoryId) issues.push('kategoria');
  if (!draft.images.length) issues.push('zdjęcia');
  if (!draft.description.trim() && !draft.offerTemplate) issues.push('opis');
  return issues;
}
export function publicationIssues(draft: AllegroDraft): string[] {
  const issues = draftIssues(draft);
  if (draft.title.trim().length < 12 || draft.title.trim().length > 75) issues.push('tytuł (12–75 znaków)');
  if (!draft.condition) issues.push('stan produktu');
  if (!draft.shippingRatesId) issues.push('cennik wysyłki');
  if (!draft.returnPolicyId) issues.push('warunki zwrotów');
  if (!draft.warrantyId) issues.push('warunki reklamacji');
  if (!draft.handlingTime) issues.push('czas wysyłki');
  if (!draft.responsibleProducerName?.trim()) issues.push('Producent odpowiedzialny (GPSR) - wpisz nazwę danych producenta zapisanych na koncie Allegro');
  else if (draft.responsibleProducerName.trim().length > 50) issues.push('Producent odpowiedzialny (GPSR) - maksymalnie 50 znaków');
  return issues;
}

export function parameterField(d: AllegroParameterDefinition) {
  const name = d.name.trim().toLocaleLowerCase('pl');
  if (d.id === '11323') return 'condition';
  if (/^(ean|gtin)\b/i.test(name)) return 'ean';
  if (name === 'producent') return 'manufacturer';
  if (d.id === '224017' || name === 'kod producenta') return 'manufacturerCode';
  return 'parameter-' + d.id;
}

export function parameterRequired(d: AllegroParameterDefinition, draft: AllegroDraft) {
  return !!(d.required || (d.requiredForProduct && !draft.allegroProductId));
}

export function parameterError(draft: AllegroDraft, d: AllegroParameterDefinition): string | undefined {
  const field = parameterField(d);
  if (field === 'condition' || (field === 'ean' && draft.allegroProductId)) return;
  const direct = field === 'manufacturer' || field === 'manufacturerCode' || field === 'ean'
    ? draft[field]?.trim() : undefined;
  const saved = draft.parameterCategoryId === draft.categoryId ? draft.parameters?.find(p => p.id === d.id) : undefined;
  const required = parameterRequired(d, draft);
  const rules = d.restrictions || {};
  const ids = saved?.valuesIds?.filter(id => id.trim()) || [];
  let values = direct ? [direct] : saved?.values?.map(v => v.trim()).filter(Boolean) || [];
  if (rules.range) {
    const from = saved?.rangeValue?.from.trim(), to = saved?.rangeValue?.to.trim();
    if (!required && !from && !to) return;
    if (!from || !to) return 'Podaj obie granice zakresu.';
    values = [from, to];
  } else if (d.type === 'dictionary') {
    if (direct) {
      if (d.dictionary?.length && !d.options?.customValuesEnabled &&
        !d.dictionary.some(entry => entry.value.trim().toLocaleLowerCase('pl') === direct.toLocaleLowerCase('pl')))
        return 'Wybierz wartość z listy dla tej kategorii.';
      return;
    }
    if (!ids.length) return required || values.length ? 'Wybierz wartość z listy.' : undefined;
    if (!rules.multipleChoices && ids.length > 1) return 'Wybierz tylko jedną wartość.';
    if (new Set(ids).size !== ids.length) return 'Usuń powtarzające się wartości.';
    if (d.dictionary?.length && ids.some(id => !d.dictionary!.some(entry => entry.id === id)))
      return 'Wybierz ponownie wartość z aktualnej listy.';
    if (d.options?.customValuesEnabled && ids.includes(d.options.ambiguousValueId || '') && !values.length)
      return 'Wpisz własną wartość dla wybranej opcji.';
    return;
  }
  if (!values.length) return required ? 'Uzupełnij parametr.' : undefined;
  if (!rules.range && rules.allowedNumberOfValues != null && values.length > rules.allowedNumberOfValues)
    return `Maksymalna liczba wartości: ${rules.allowedNumberOfValues}.`;
  for (const value of values) {
    if (d.type === 'integer' || d.type === 'float') {
      if (d.type === 'integer' && !/^-?\d+$/.test(value)) return 'Wpisz liczbę całkowitą.';
      if (!/^-?\d+(?:\.\d+)?$/.test(value) || !Number.isFinite(Number(value))) return 'Wpisz prawidłową liczbę.';
      if (rules.min != null && Number(value) < rules.min) return `Minimalna wartość: ${rules.min}.`;
      if (rules.max != null && Number(value) > rules.max) return `Maksymalna wartość: ${rules.max}.`;
      if (rules.precision != null && (value.split('.')[1]?.length || 0) > rules.precision)
        return `Maksymalna liczba miejsc po przecinku: ${rules.precision}.`;
    } else {
      if (rules.minLength != null && value.length < rules.minLength) return `Minimalna liczba znaków: ${rules.minLength}.`;
      if (rules.maxLength != null && value.length > rules.maxLength) return `Maksymalna liczba znaków: ${rules.maxLength}.`;
    }
  }
  if (rules.range && Number(values[0]) > Number(values[1])) return 'Wartość „Od” nie może być większa niż „Do”.';
}

export function parameterIssues(draft: AllegroDraft, definitions: AllegroParameterDefinition[]) {
  return definitions.flatMap(parameter => {
    const reason = parameterError(draft, parameter);
    return reason ? [{ parameter, reason }] : [];
  });
}

export function missingParameters(draft: AllegroDraft, definitions: AllegroParameterDefinition[]) {
  return parameterIssues(draft, definitions).map(issue => issue.parameter);
}
