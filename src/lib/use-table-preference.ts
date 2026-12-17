import { useEffect, useState } from 'react';
import { readTablePreference, writeTablePreference } from './table-preferences';

export function useTablePreference<T>(name: string, fallback: T) {
  // SSR and the first browser render must use the same value.
  const [value, setValue] = useState<T>(fallback);
  const [restoredName, setRestoredName] = useState<string>();
  useEffect(() => {
    setValue(readTablePreference(name, fallback));
    setRestoredName(name);
  }, [name, fallback]);
  useEffect(() => {
    if (restoredName === name) writeTablePreference(name, value);
  }, [name, value, restoredName]);
  return [value, setValue] as const;
}
