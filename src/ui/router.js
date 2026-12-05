// Hash router (T6): #/home, #/add, #/accounts, #/report, #/debts, #/settings, #/account/<id>, #/tx, #/plan, #/edit/<id>
export function parseHash(hash = location.hash) {
  const raw = hash.replace(/^#\/?/, '');
  const [path, qs] = raw.split('?');
  const [name, param] = path.split('/');
  return { name: name || 'home', param: param ? decodeURIComponent(param) : undefined, query: Object.fromEntries(new URLSearchParams(qs || '')) };
}
export function navigate(to, { replace = false } = {}) {
  const h = to.startsWith('#') ? to : '#/' + to.replace(/^\//, '');
  if (replace) { history.replaceState(null, '', h); window.dispatchEvent(new HashChangeEvent('hashchange')); }
  else location.hash = h;
}
