const T = require('./web/algoritmos.js');
const P = [[37.4115,-6.0012],[37.3990,-5.9935],[37.4025,-5.9870],[37.3861,-5.9734],[37.3838,-6.0068],
           [37.3765,-6.0021],[37.3812,-5.9865],[37.3758,-5.9782],[37.3585,-5.9869],[37.3482,-5.9825]]
  .map(([lat, lon]) => ({ lat, lon }));
function caso(ids, esperado) {
  const D = T.matrizDistancias(ids.map((i) => P[i]));
  const nn = T.vecinoMasCercano(D), op = T.dosOpt(D, nn.ruta), kr = T.kruskalAtajos(D), ex = T.exacto(D);
  const got = { opt: ex.metros, nn: nn.metros, dosopt: op.metros, mst: kr.peso, kruskal: kr.metros, circuitos: ex.circuitos };
  const ok = Object.keys(esperado).every((k) => esperado[k] === got[k]);
  console.log(ok ? 'OK ' : 'FALLO', JSON.stringify(got), 'ruta óptima', ex.ruta.map((k) => ids[k]).join('-'));
  if (!ok) process.exitCode = 1;
}
caso([0,1,2,3,4,5,6,7,8,9], { opt: 17245, nn: 20738, dosopt: 17245, mst: 12136, kruskal: 21246, circuitos: 181440 });
caso([0,1,2,4,8], { opt: 13278, dosopt: 13421 });
const t0 = Date.now(); const D11 = T.matrizDistancias(P.concat([{ lat: 37.39, lon: -5.99 }]));
const e11 = T.exacto(D11); console.log('11 vértices:', e11.circuitos, 'circuitos en', Date.now() - t0, 'ms');

// Grafo dirigido aleatorio: exacto contra fuerza bruta, 2-opt coherente, árbol ≤ óptimo
function perms(a) { if (a.length <= 1) return [a]; return a.flatMap((x, i) => perms(a.slice(0, i).concat(a.slice(i + 1))).map((p) => [x, ...p])); }
for (let t = 0; t < 30; t++) {
  const n = 4 + (t % 5);
  const D = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 0 : 100 + Math.floor(Math.random() * 900))));
  const fb = Math.min(...perms([...Array(n).keys()].slice(1)).map((p) => T.coste(D, [0, ...p])));
  const ex = T.exacto(D), nn = T.vecinoMasCercano(D), op = T.dosOpt(D, nn.ruta), kr = T.kruskalAtajos(D);
  const ok = ex.metros === fb && op.metros === T.coste(D, op.ruta) && op.metros <= nn.metros && kr.peso <= fb && ex.circuitos === T.numCircuitos(n, true);
  if (!ok) { console.log('FALLO dirigido', n, ex.metros, fb, op.metros, T.coste(D, op.ruta), kr.peso); process.exitCode = 1; }
}
console.log('dirigido: 30 casos comprobados');
