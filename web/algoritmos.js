/* =====================================================================
   Problema del viajante (TSP) — algoritmos de la app del Grupo L · MATI
   Mismos convenios que la memoria y que el laboratorio de SageMath:
   · Grafo completo K_n; vértice 0 = almacén.
   · Peso de cada arista: distancia de Haversine (R = 6371 km)
     redondeada al metro ANTES de optimizar. Todo se suma en metros.
   · Empates: siempre por identificador (el menor primero).
   Funciona en el navegador, en un Web Worker y en Node (para pruebas).
   ===================================================================== */
(function (raiz) {
  'use strict';

  const R_TIERRA_KM = 6371.0;

  /** Distancia en METROS (entero) entre dos puntos {lat, lon}. */
  function haversineMetros(p, q) {
    const rad = Math.PI / 180;
    const f1 = p.lat * rad, f2 = q.lat * rad;
    const df = (q.lat - p.lat) * rad, dl = (q.lon - p.lon) * rad;
    const a = Math.sin(df / 2) ** 2 + Math.cos(f1) * Math.cos(f2) * Math.sin(dl / 2) ** 2;
    return Math.round(2 * R_TIERRA_KM * Math.asin(Math.sqrt(a)) * 1000);
  }

  /** Matriz de pesos del grafo completo (simétrica, diagonal 0). */
  function matrizDistancias(puntos) {
    const n = puntos.length;
    const D = Array.from({ length: n }, () => new Array(n).fill(0));
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++)
        D[i][j] = D[j][i] = haversineMetros(puntos[i], puntos[j]);
    return D;
  }

  /** Coste de un ciclo hamiltoniano dado como orden de vértices (cierra solo). */
  function coste(D, ruta) {
    let s = 0;
    for (let k = 0; k < ruta.length; k++) s += D[ruta[k]][ruta[(k + 1) % ruta.length]];
    return s;
  }

  /** ¿d(i,j) = d(j,i) para todo par? (línea recta: sí; por calles: casi nunca) */
  function esSimetrica(D) {
    for (let i = 0; i < D.length; i++) for (let j = i + 1; j < D.length; j++) if (D[i][j] !== D[j][i]) return false;
    return true;
  }

  /* ---------------- Vecino más cercano ---------------- */
  function vecinoMasCercano(D, pasos) {
    const n = D.length;
    const ruta = [0];
    const pendiente = new Array(n).fill(true);
    pendiente[0] = false;
    for (let k = 1; k < n; k++) {
      const u = ruta[ruta.length - 1];
      let mejor = -1;
      for (let v = 1; v < n; v++)
        if (pendiente[v] && (mejor < 0 || D[u][v] < D[u][mejor])) mejor = v; // empate → menor id
      if (pasos) pasos.push({ tipo: 'vecino', desde: u, hasta: mejor, d: D[u][mejor], ruta: ruta.concat(mejor) });
      ruta.push(mejor);
      pendiente[mejor] = false;
    }
    if (pasos) pasos.push({ tipo: 'vuelta', desde: ruta[n - 1], hasta: 0, d: D[ruta[n - 1]][0], ruta: ruta.slice() });
    return { ruta, metros: coste(D, ruta) };
  }

  /* ---------------- Mejora local 2-opt ----------------
     Igual que el laboratorio de Sage: se recorren los pares (i, j) en orden
     creciente, se invierte el tramo ruta[i..j] y se acepta si reduce el coste.
     Se repite hasta una pasada completa sin mejoras → óptimo local. */
  function dosOpt(D, rutaInicial, pasos) {
    const n = rutaInicial.length;
    let ruta = rutaInicial.slice();
    let mejorCoste = coste(D, ruta);
    const simetrica = esSimetrica(D);
    let mejora = true;
    while (mejora) {
      mejora = false;
      for (let i = 1; i < n - 1; i++) {
        for (let j = i + 1; j < n; j++) {
          const a = ruta[i - 1], b = ruta[i], c = ruta[j], d = ruta[(j + 1) % n];
          let nueva = null, delta;
          if (simetrica) {
            // Quitar a–b y c–d; poner a–c y b–d (cálculo incremental, mismo resultado)
            delta = D[a][c] + D[b][d] - D[a][b] - D[c][d];
          } else {
            // Grafo dirigido: al invertir el tramo cambia el sentido de sus arcos → coste completo
            nueva = ruta.slice(0, i).concat(ruta.slice(i, j + 1).reverse(), ruta.slice(j + 1));
            delta = coste(D, nueva) - mejorCoste;
          }
          if (delta < 0) {
            nueva = nueva || ruta.slice(0, i).concat(ruta.slice(i, j + 1).reverse(), ruta.slice(j + 1));
            mejorCoste += delta;
            if (pasos) pasos.push({ tipo: '2opt', quitadas: [[a, b], [c, d]], puestas: [[a, c], [b, d]],
                                    ahorro: -delta, antes: ruta, ruta: nueva, metros: mejorCoste });
            ruta = nueva;
            mejora = true;
          }
        }
      }
    }
    return { ruta, metros: mejorCoste };
  }

  /* ---------------- Árbol generador mínimo (Kruskal) ----------------
     Si el grafo es dirigido, cada arista {i, j} pesa min(d(i,j), d(j,i)):
     el árbol sigue siendo una cota inferior del mejor ciclo dirigido. */
  function kruskal(D, pasos) {
    const n = D.length;
    const aristas = [];
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) aristas.push([Math.min(D[i][j], D[j][i]), i, j]);
    aristas.sort((x, y) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2]);
    const padre = Array.from({ length: n }, (_, i) => i);
    const raizDe = (x) => { while (padre[x] !== x) { padre[x] = padre[padre[x]]; x = padre[x]; } return x; };
    const arbol = [];
    let peso = 0, descartadas = 0;
    for (const [d, i, j] of aristas) {
      if (arbol.length === n - 1) break;
      const ri = raizDe(i), rj = raizDe(j);
      if (ri === rj) { descartadas++; continue; }           // formaría un ciclo
      padre[ri] = rj;
      arbol.push([i, j, d]);
      peso += d;
      if (pasos) pasos.push({ tipo: 'kruskal', arista: [i, j], d, descartadasAntes: descartadas, arbol: arbol.slice(), peso });
      descartadas = 0;
    }
    return { arbol, peso };
  }

  /* ---------------- Kruskal "ida y vuelta" con atajos ----------------
     Recorrer el árbol desde el almacén (preorden, ramas por id creciente)
     equivale a pasar dos veces por cada arista y saltarse los repetidos. */
  function kruskalAtajos(D, pasos) {
    const n = D.length;
    const { arbol, peso } = kruskal(D, pasos);
    const ady = Array.from({ length: n }, () => []);
    for (const [i, j] of arbol) { ady[i].push(j); ady[j].push(i); }
    ady.forEach((l) => l.sort((x, y) => x - y));
    const ruta = [], paseo = [];
    (function dfs(u, p) {
      ruta.push(u); paseo.push(u);
      for (const v of ady[u]) if (v !== p) { dfs(v, u); paseo.push(u); }
    })(0, -1);
    if (pasos) pasos.push({ tipo: 'atajos', arbol, peso, paseo, ruta: ruta.slice() });
    return { ruta, metros: coste(D, ruta), arbol, peso, paseoDoble: coste(D, paseo.slice(0, -1)) };
  }

  /* ---------------- Exacto: enumeración de todos los circuitos ----------------
     Se fija el almacén y se generan las permutaciones de las demás paradas.
     Si el grafo es simétrico, cada circuito y su inverso cuestan lo mismo:
     solo se evalúa el sentido con primera parada < última → (n−1)!/2.
     Si es dirigido (calles con sentido único) hay que mirar los (n−1)!. */
  function exacto(D) {
    const n = D.length;
    const simetrica = esSimetrica(D);
    if (n <= 2) { const r = [...Array(n).keys()]; return { ruta: r, metros: coste(D, r), circuitos: 1 }; }
    let mejor = Infinity, mejorRuta = null, circuitos = 0;
    const perm = new Array(n); perm[0] = 0;
    const usado = new Array(n).fill(false); usado[0] = true;
    (function rec(k, acum) {
      if (k === n) {
        if (!simetrica || perm[1] < perm[n - 1]) {
          circuitos++;
          const total = acum + D[perm[n - 1]][0];
          if (total < mejor) { mejor = total; mejorRuta = perm.slice(); }
        }
        return;
      }
      for (let v = 1; v < n; v++) {
        if (usado[v]) continue;
        usado[v] = true; perm[k] = v;
        rec(k + 1, acum + D[perm[k - 1]][v]);
        usado[v] = false;
      }
    })(1, 0);
    return { ruta: mejorRuta, metros: mejor, circuitos };
  }

  /** Ciclos hamiltonianos distintos de K_n: (n−1)!/2, o (n−1)! si el grafo es dirigido. */
  function numCircuitos(n, dirigido = false) {
    if (n < 3) return 1;
    let f = 1; for (let k = 2; k <= n - 1; k++) f *= k;
    return dirigido ? f : f / 2;
  }

  const API = { esSimetrica, haversineMetros, matrizDistancias, coste, vecinoMasCercano, dosOpt, kruskal, kruskalAtajos, exacto, numCircuitos };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else raiz.TSP = API;
})(typeof self !== 'undefined' ? self : this);
