import { useEffect, useState } from "react";
import { authenticatedFetch } from "../../lib/auth";
import type { Snapshot, Settings, Values } from "../../lib/product-settings";
import type { Rule } from "../../lib/product-automations";

async function request(path: string, body?: object): Promise<Snapshot> {
  const response = await authenticatedFetch(
    "/v1/admin/catalog/settings" + path,
    body
      ? {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.settings)
    throw Error(data?.error || "Nie udało się pobrać danych produktów.");
  return data;
}

export function useProductSettings(path = "") {
  const [data, setData] = useState<Snapshot>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, refresh] = useState(0);
  useEffect(() => {
    let active = true;
    setData(undefined);
    setError("");
    request(path)
      .then((result) => {
        if (active) setData(result);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [revision, path]);
  async function save(
    change:
      | { settings: Settings }
      | { values: Values; manual?: string }
      | { rules: Rule[] },
  ) {
    if (!data?.canManage || busy) return false;
    setBusy(true);
    setError("");
    try {
      setData(
        await request(path, {
          ...change,
          version: data.version,
          itemVersion: data.itemVersion,
        }),
      );
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  return {
    data,
    error,
    clearError: () => setError(""),
    busy,
    save,
    reload: () => refresh((n) => n + 1),
  };
}
