/** Unwrap nested AggregateError / cause chains from mysql2 */
export function rootCause(err) {
  let e = err;
  for (let i = 0; i < 6 && e; i++) {
    if (e.code != null || e.errno != null) return e;
    e = e.cause;
  }
  return err;
}

export function isMysqlUnavailable(err) {
  const e = rootCause(err);
  const code = e?.code;
  const errno = e?.errno;
  const msg = String(e?.message || err?.message || '');
  if (code === 'ECONNREFUSED' || code === 'ENOTFOUND' || code === 'EAI_AGAIN') return true;
  if (/ECONNREFUSED|ETIMEDOUT|connect timed out/i.test(msg)) return true;
  if (code === 'ER_ACCESS_DENIED_ERROR' || errno === 1045) return true;
  if (code === 'ER_BAD_DB_ERROR' || errno === 1049) return true;
  if (code === 'ER_NO_SUCH_TABLE' || errno === 1146) return true;
  if (errno != null && /mysql|sqlstate/i.test(msg)) return true;
  return false;
}
