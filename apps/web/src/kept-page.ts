// As useState, beginning with what the page showed last.
import { useCallback, useState } from "react";
import { keepPage, keptPage } from "./kept-pages.ts";

export function useKeptPage<T>(name: string): [T | null, (next: T | null) => void] {
  const [what, setWhat] = useState<T | null>(() => keptPage<T>(name));
  const set = useCallback((next: T | null): void => { keepPage(name, next); setWhat(next); }, [name]);
  return [what, set];
}
