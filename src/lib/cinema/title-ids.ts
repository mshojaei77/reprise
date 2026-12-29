export const UUID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

export function validTitleIds(ids: readonly string[]) {
  return [...new Set(ids.filter(id => UUID.test(id)))];
}
