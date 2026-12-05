// Undo for soft deletes: store.remove() only marks a record archived; this flips it back. Never touches history.
export async function restoreArchived(store, kind, id) {
  const rec = store.list(kind, { includeArchived: true }).find((x) => x.id === id);
  if (rec && rec.archived) await store.put(kind, { id, archived: false });
}
/** Archived (deleted) accounts and deals, newest first, for the Settings restore list. */
export function archivedItems(store) {
  const mk = (kind, label) => store.list(kind, { includeArchived: true }).filter((x) => x.archived).map((x) => ({ kind, id: x.id, name: x.name, label, at: x.updatedAt }));
  return [...mk('reProjects', 'فایل املاک'), ...mk('accounts', 'حساب یا دارایی')].sort((a, b) => (b.at || '').localeCompare(a.at || ''));
}
