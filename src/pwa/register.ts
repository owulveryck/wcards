/** Active le mode hors ligne. onUpdate reçoit la fonction qui applique la nouvelle version. */
export async function registerWorker(onUpdate: (apply: () => void) => void): Promise<string> {
  if (!import.meta.env.PROD) return 'désactivé en développement';
  if (!('serviceWorker' in navigator)) return 'non pris en charge';
  const sw = navigator.serviceWorker;
  let asked = false;
  sw.addEventListener('controllerchange', () => {
    if (asked) location.reload();
  });
  const reg = await sw.register(`${import.meta.env.BASE_URL}sw.js`, { updateViaCache: 'none' });
  const offer = (w: ServiceWorker) =>
    onUpdate(() => {
      asked = true;
      w.postMessage('activate');
    });
  // Sans contrôleur, c'est la première installation : rien à proposer.
  if (reg.waiting && sw.controller) offer(reg.waiting);
  reg.addEventListener('updatefound', () => {
    const w = reg.installing;
    w?.addEventListener('statechange', () => {
      if (w.state === 'installed' && sw.controller) offer(w);
    });
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void reg.update().catch(() => {});
  });
  await sw.ready;
  return 'prêt';
}
