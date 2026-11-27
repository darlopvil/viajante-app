/* Calcula el método exacto en segundo plano para no congelar la página. */
importScripts('algoritmos.js');
self.onmessage = (e) => {
  const { D, id } = e.data;
  const t0 = performance.now();
  const r = TSP.exacto(D);
  const ms = performance.now() - t0;
  self.postMessage({ id, ...r, ms });
};
