export type AllegroParameter = {
  id: string; name: string; product: boolean;
  values?: string[]; valuesIds?: string[]; rangeValue?: { from: string; to: string };
};
export type AllegroParameterDefinition = {
  id: string; name: string; type: string; required?: boolean; requiredForProduct?: boolean; unit?: string | null;
  options?: { describesProduct?: boolean; customValuesEnabled?: boolean; ambiguousValueId?: string | null };
  restrictions?: { multipleChoices?: boolean; range?: boolean; minLength?: number; maxLength?: number;
    allowedNumberOfValues?: number; min?: number; max?: number; precision?: number };
  dictionary?: Array<{ id: string; value: string }>;
};
export function normalizeParameters(value: unknown): AllegroParameter[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 200) throw new Error('Nieprawidłowa lista parametrów Allegro.');
  const ids = new Set<string>();
  return value.map(item => {
    if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !/^\d{1,30}$/.test(item.id)
      || ids.has(item.id) || typeof item.name !== 'string' || item.name.length > 200 || typeof item.product !== 'boolean') throw new Error('Nieprawidłowy parametr Allegro.');
    ids.add(item.id);
    const result: AllegroParameter = { id: item.id, name: item.name, product: item.product };
    for (const key of ['values', 'valuesIds'] as const) {
      if (item[key] === undefined) continue;
      if (!Array.isArray(item[key]) || item[key].length > 100 || item[key].some((v: unknown) => typeof v !== 'string' || v.length > 2000)) throw new Error(`Nieprawidłowa wartość parametru ${item.name}.`);
      result[key] = item[key].map((v: string) => v.trim()).filter(Boolean);
    }
    if (item.rangeValue !== undefined) {
      if (!item.rangeValue || ['from', 'to'].some(key => typeof item.rangeValue[key] !== 'string' || item.rangeValue[key].length > 100)) throw new Error(`Nieprawidłowy zakres parametru ${item.name}.`);
      result.rangeValue = { from: item.rangeValue.from.trim(), to: item.rangeValue.to.trim() };
    }
    return result;
  }).filter(item => item.values?.length || item.valuesIds?.length || item.rangeValue?.from || item.rangeValue?.to);
}

export function parameterPayload(parameter: AllegroParameter) {
  const { id, values, valuesIds, rangeValue } = parameter;
  return { id, ...(values?.length ? { values } : {}), ...(valuesIds?.length ? { valuesIds } : {}), ...(rangeValue ? { rangeValue } : {}) };
}
