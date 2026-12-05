// Time-sortable random ids. 'k' + base36 ms timestamp + 8 random base36 chars.
export function newId(now = Date.now()) {
  const r = crypto.getRandomValues(new Uint32Array(2));
  return now.toString(36) + r[0].toString(36).padStart(7, '0').slice(0, 7) + r[1].toString(36).slice(0, 4);
}
