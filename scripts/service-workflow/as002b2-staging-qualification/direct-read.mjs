// Pure classification predicates for the managed runner's direct-read and
// stale-revision probes (offline-testable). The runner imports these so the
// regression tests exercise the exact production predicates.
export function classifyDirectRead(res) {
  return (res.status === 401 || res.status === 403) && res?.body?.code === '42501';
}

export function classifyStaleRevision(res, expectedRevision) {
  return (
    res.status === 409 &&
    res?.body?.code === 'PT409' &&
    res?.body?.details === 'stale_revision' &&
    res?.body?.hint === String(expectedRevision)
  );
}
