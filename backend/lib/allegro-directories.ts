import { AllegroError, type AllegroOAuth } from "./allegro-oauth.ts";
import { parseRules } from "../../src/lib/allegro-bindings.ts";
import type { getStore } from "./app-store.ts";

export async function allegroDirectory(
  request: Request,
  service: AllegroOAuth,
  accountId: string,
  storage: ReturnType<typeof getStore>,
  organization: string,
  user: string,
) {
  const url = new URL(request.url);
  const resource = url.pathname.split("/").pop();
  const status = await service.status(accountId);
  if (!status.connected || status.reconnect || !status.account?.id)
    throw new AllegroError(
      "Połącz konto Allegro w Integracjach, aby pobrać dane.",
      409,
    );
  const seller = { id: status.account.id, name: status.account.login };
  const read = async (path: string) => {
    const response = await service.api(accountId, path, {}, seller.id);
    if (!response.ok)
      throw new AllegroError(
        "Nie udało się pobrać danych z Allegro. Sprawdź uprawnienia konta i ponów próbę.",
        response.status,
      );
    return response.json();
  };
  if (resource === "bindings") {
    // Templates belong to the current user, not every member of the organization.
    const key = `allegro-bindings:${organization}:${user}:${seller.id}`;
    const current = await storage.getWithMetadata(key, { type: "json" });
    if (request.method === "GET")
      return {
        seller,
        rules: current?.data || [],
        version: current?.etag || "",
      };
    if (request.method !== "PUT")
      throw new AllegroError("Niedozwolona metoda.", 405);
    const raw = await request.text();
    if (raw.length > 1500000)
      throw new AllegroError("Za dużo powiązań w jednym zapisie.", 413);
    let input, rules;
    try {
      input = JSON.parse(raw);
      rules = parseRules(input?.rules);
    } catch {
      throw new AllegroError("Nieprawidłowe lub powtórzone powiązania.", 400);
    }
    const conflict =
      "Zmieniono konto lub powiązania. Odśwież dane przed zapisem.";
    if (input.sellerId !== seller.id || input.version !== (current?.etag || ""))
      throw new AllegroError(conflict, 409);
    const result = await storage.setJSON(
      key,
      rules,
      current ? { onlyIfMatch: current.etag } : { onlyIfNew: true },
    );
    if (!result.modified) throw new AllegroError(conflict, 409);
    return { seller, rules, version: result.etag };
  }
  if (request.method !== "GET")
    throw new AllegroError("Niedozwolona metoda.", 405);
  if (resource === "shipping-rates") {
    const id = url.searchParams.get("id");
    if (id) {
      if (!/^[\w-]{1,100}$/.test(id))
        throw new AllegroError("Nieprawidłowy cennik.", 400);
      const [rate, methods] = await Promise.all([
        read("/sale/shipping-rates/" + id),
        read("/sale/delivery-methods"),
      ]);
      const names = new Map(
        methods.deliveryMethods.map((m: any) => [m.id, m.name]),
      );
      return {
        seller,
        rates: rate.rates.map((item: any) => ({
          name: names.get(item.deliveryMethod.id) || item.deliveryMethod.id,
          cost: item.firstItemRate,
          quantity: item.maxQuantityPerPackage,
          weight: item.maxPackageWeight,
          time: item.shippingTime,
        })),
      };
    }
    const { shippingRates } = await read("/sale/shipping-rates");
    return {
      seller,
      items: shippingRates.map(({ id, name }: any) => ({ id, name })),
    };
  }
  const items = [];
  const producer = resource === "responsible-producers";
  for (let offset = 0; offset <= (producer ? 50000 : 16000); offset += 1000) {
    const page = await read(
      (producer ? "/sale/responsible-producers" : "/sale/responsible-persons") +
        "?limit=1000&offset=" +
        offset,
    );
    const records = producer
      ? page.responsibleProducers
      : page.responsiblePersons;
    if (!Array.isArray(records))
      throw new AllegroError("Nieprawidłowa odpowiedź Allegro.", 502);
    items.push(...records);
    if (items.length >= page.totalCount || records.length < 1000) break;
  }
  return { seller, items };
}
