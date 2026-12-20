import { useCoarsePointer } from './useCoarsePointer';
import { useCompactUi } from './useCompactUi';

/** Tap-to-play / drag tactile — pointeur grossier ou layout compact. */
export function useTouchPlayMode(): boolean {
  const compact = useCompactUi();
  const coarse = useCoarsePointer();
  return compact || coarse;
}
