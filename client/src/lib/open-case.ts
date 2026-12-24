/**
 * The case to pick when a page's address names one: the person's own case, if it isn't
 * the one already picked. Nothing for a case that isn't in their list, or a wrong address.
 */
export function case_opened_by_address(
  in_address: number | null,
  picked: number | null | undefined,
  own_cases: ReadonlyArray<{ id: number }> | undefined,
): number | null {
  if (!in_address || in_address === picked) return null;
  return own_cases?.some(own => own.id === in_address) ? in_address : null;
}
