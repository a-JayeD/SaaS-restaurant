import { useCallback, useRef, useState } from 'react';

export const newKey = (): string => crypto.randomUUID();

/**
 * One idempotency key per user action (D-27): created when the screen/action starts, reused for every retry
 * of that action, and renewed only after the server confirmed success (or the user starts a different action).
 */
export function useIdempotencyKey() {
  const [key, setKey] = useState<string>(() => newKey());
  const ref = useRef(key);
  ref.current = key;
  const renew = useCallback(() => setKey(newKey()), []);
  return { key, renew, current: () => ref.current };
}
