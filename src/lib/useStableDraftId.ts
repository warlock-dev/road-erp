import { useCallback, useRef } from 'react';
import { newClientId } from './ids';

/**
 * Keeps a client-generated record ID stable across retries so tapping "Save"
 * again after a timeout or transient error cannot create duplicate records.
 * Call `rotate()` only after a successful save or explicit form reset/cancel.
 */
export function useStableDraftId(prefix: string) {
  const ref = useRef<string | null>(null);

  const getId = useCallback((): string => {
    if (!ref.current) {
      ref.current = newClientId(prefix);
    }
    return ref.current;
  }, [prefix]);

  const rotate = useCallback((): void => {
    ref.current = null;
  }, []);

  return { getId, rotate };
}
