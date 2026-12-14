import { useEffect, useState } from 'react';
import { readTablePreference, writeTablePreference } from './table-preferences';

export function useTablePreference<T>(name: string, fallback: T) {
  const [value, setValue] = useState<T>(() => readTablePreference(name, fallback));
  useEffect(() => { writeTablePreference(name, value); }, [name, value]);
  return [value, setValue] as const;
}
