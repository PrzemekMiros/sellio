type Parameter = { id: string; name: string };

// Match the exact submitted (or returned) arrays. Draft order differs after
// separating product and offer parameters. Never persist provider messages or values.
export function invalidOfferParameters(errors: unknown, body: any, definitions: Parameter[] = []) {
  const found = new Map<string, Parameter>();
  const names = new Map(definitions.map(({ id, name }) => [id, name]));
  function add(id: unknown, requireDefinition = false) {
    if (typeof id !== 'string' || !/^\d{1,30}$/.test(id)) return;
    const name = names.get(id);
    if (requireDefinition && !name) return;
    found.set(id, { id, name: name?.slice(0, 200) || '' });
  }
  if (!Array.isArray(errors)) return [];
  for (const error of errors) {
    const path = typeof error?.path === 'string' ? error.path.replace(/\[(\d+)\]/g, '.$1').replace(/^\//, '').replaceAll('/', '.') : '';
    const match = /^(?:productSet\.(\d+)\.product\.)?parameters\.(\d+)(?:\.|$)/.exec(path);
    if (match) {
      const owner = match[1] === undefined ? body : body?.productSet?.[Number(match[1])]?.product;
      const parameter = owner?.parameters?.[Number(match[2])];
      if (parameter?.id) add(parameter.id);
      else if (parameter?.name) {
        const matches = definitions.filter(d => d.name === parameter.name);
        if (matches.length === 1) add(matches[0].id);
      }
      continue;
    }
    // Missing parameters have no array index. Accept only identifiers from
    // explicit parameter references that exist in this category's dictionary.
    if (!/(^|\.)parameters$/.test(path) && !/parameter/i.test(error?.code || '')) continue;
    add(String(error.parameterId ?? ''), true);
    for (const text of [error.message, error.userMessage]) {
      if (typeof text !== 'string') continue;
      const missing = /^Missing required parameters:\s*([\d,\s]+)\.?$/i.exec(text);
      if (missing) for (const id of missing[1].split(/[,\s]+/)) add(id, true);
      for (const ref of text.matchAll(/\b(?:parameter|parametr)\s+[`'"]?(\d{1,30})\s*:/gi)) add(ref[1], true);
    }
  }
  return [...found.values()];
}
