export function isOffline() {
  return process.env.REPRISE_OFFLINE_MODE !== 'false';
}
