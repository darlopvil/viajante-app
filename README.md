# App web · Problema del viajante — v1.6

Grupo L · MATI · Universidad de Sevilla · Curso 2026/27

Una furgoneta sale de un almacén, reparte paquetes por Sevilla y vuelve. La app dibuja la
ruta que propone cada algoritmo y compara sus km con el óptimo. Todo se calcula en el
navegador. El servidor solo entrega los archivos.

```
viajante-app/
├── web/                        la página (HTML + JS + Leaflet, unos 260 KB)
│   └── config.js               lo único que puede hacer falta tocar
├── docker-compose.yml.example  nginx que sirve la web
├── nginx.conf                  configuración de ese nginx
└── comprobar.js                comprueba que los algoritmos dan los números de la memoria
```

---

## 1. Ponerla en marcha

### Rápido (en tu PC)

```bash
python3 -m http.server 8090 -d web      # → http://localhost:8090
```

Ábrela por `http://` y no con doble clic sobre el archivo. Las rutas por calles se piden al
servidor público de OSRM.

### En el servidor, con Docker

```bash
cp docker-compose.yml.example docker-compose.yml
docker compose up -d      # → http://IP:8090
docker compose down       # para darla de baja tras la corrección
```

Con esto basta: las rutas por calles se piden al servidor público de OSRM, así que solo hace
falta que haya Internet.

### `web/config.js`

| Opción | Qué hace |
|---|---|
| `DISTANCIA_INICIAL` | `'recta'` (como SageMath) o `'calles'`: cómo se abre la página. |
| `OSRM_URLS` | Servidores de rutas por calles, en orden (por defecto, el público de demostración). |

---

## 2. Cómo se usa

El botón **i**, arriba a la derecha, abre una ventana con este mismo resumen. La pantalla
tiene dos partes: el panel de la izquierda, donde se eligen las cosas, y el mapa, donde se
ven los resultados.

### 1 · Escenario

Solo hay un escenario activo a la vez, que es el botón oscuro.

| Botón | Qué hace |
|---|---|
| **Ruta por defecto** | El caso de la memoria y de SageMath: almacén en la Cartuja + 9 entregas. |
| **Contraejemplo** | 4 entregas en las que 2-opt no llega al óptimo (apartado 3). |
| **Vaciar** | Deja solo el almacén para añadir paradas a mano. |
| **Aleatorias [n]** | Genera n entregas al azar por Sevilla. Al cambiar el número se genera otro reparto. |

- **Si mueves, añades o borras una parada** de la ruta por defecto o del contraejemplo, su
  botón se apaga: ya no es ese caso y sus km dejan de coincidir con la memoria.
- **Al pinchar en el mapa:**
  - *Añadir entrega*: cada clic en el mapa añade una parada.
  - *Mover almacén*: el siguiente clic coloca ahí el almacén.
- **Distancias:** *Línea recta* o *Por calles* (apartado 4).
- **En el mapa**, las paradas se mueven arrastrándolas y se borran con clic derecho. El almacén
  (cuadrado rojo, número 0) no se puede borrar.
- **Paradas (n)** despliega la lista: se puede cambiar el nombre de una parada o borrarla (✕).
  El número solo identifica la parada y el orden de reparto lo decide cada algoritmo. Por eso
  no se pueden reordenar: renumerar los vértices da un grafo isomorfo, con los mismos arcos y
  pesos, y cada algoritmo encontraría la misma ruta. Los nombres no cambian nunca solos.

### 2 · Algoritmo

- **Las cuatro tarjetas:** vecino más cercano, vecino + 2-opt, Kruskal ida y vuelta, y exacto.
  La elegida se dibuja en el mapa con su color. El exacto se desactiva cuando hay demasiadas
  paradas (más de 11 en línea recta o más de 10 por calles).
- **Dibujar el árbol mínimo:** superpone el árbol generador mínimo en gris oscuro discontinuo,
  por encima de la ruta del algoritmo elegido (también en el paso a paso). Las aristas del árbol
  que coinciden con tramos de la ruta se ven como rayas sobre la línea de color. Es la cota
  inferior y su fila aparece siempre en la tabla.
- **La tarjeta de resultado** muestra:
  - los km;
  - el % sobre el óptimo;
  - el tiempo de cálculo;
  - los minutos de conducción (solo por calles);
  - el orden de visita completo.
- **Ver paso a paso:** reproduce el algoritmo decisión a decisión, con una frase en cada paso.
  - **Controles:** ◀ / ▶▶ retroceden y avanzan; ▶ lo reproduce solo; ✕ sale.
  - **2-opt:** las aristas que quita salen en rojo.
  - **Kruskal:** el árbol se construye arista a arista, luego sale la ida y vuelta y por último los atajos.

### 3 · Datos

- **Copiar tabla:** para pegarla en Word o en una hoja de cálculo.
- **Puntos (CSV)** y **Matriz (CSV):** coordenadas y distancias en metros, para usar los mismos
  pesos en SageMath.
- **Caché de rutas:** descarga las rutas por calles ya consultadas (apartado 5).

### El mapa

- **Ruta:** línea de color con flechas que indican el sentido. Al pasar el ratón por un tramo se
  ve cuál es («Tramo 5 de 10: Nervión (4) → Prado (7) · 1,234 km»).
- **Carriles:** por calles, cada tramo va desplazado a su derecha, como un carril. Si la
  furgoneta pasa dos veces por la misma calle, una en cada sentido, se ven dos líneas paralelas
  con flechas opuestas.
- **Tramo de vuelta al almacén:** discontinuo.
- **Comparación de métodos** (caja blanca):
  - Una fila por método, con sus km, su % sobre el óptimo y su tiempo. Al pulsar una fila, se dibuja ese método.
  - La última fila es el árbol mínimo, que ningún ciclo puede mejorar.
  - El botón – pliega la tabla.
- **⤢:** encuadra todas las paradas.
- **Botón de capas (arriba a la derecha):** cambia el fondo entre gris y color.
- **Por calles:** una línea de puntos gris une una parada con la calle donde la engancha OSRM.
  Pasa con las que caen dentro de un edificio, como el almacén de la Cartuja, que está dentro
  de la Escuela de Ingeniería.

---

## 3. Para qué sirve el contraejemplo

Con la ruta por defecto, 2-opt acaba justo en el óptimo (17,245 km). Eso podría hacer pensar
que 2-opt siempre acierta, pero no es así.

El contraejemplo usa el almacén y cuatro entregas: Alameda, Macarena, Triana y Reina Mercedes
(identificadores 0, 1, 2, 4 y 8 de la memoria). Con la misma regla, 2-opt termina en
**13,421 km**, mientras que el exacto encuentra **13,278 km**: 143 m menos.

Ningún intercambio de dos aristas mejora esa ruta. Es un **óptimo local**, pero existe otra
ruta más corta. Por eso hace falta un método exacto como referencia, aunque la ruta parezca
buena. Es el caso de la sección 5 de la memoria. En la exposición se puede preguntar a la
clase si 2-opt volverá a acertar antes de mostrarlo.

## 4. Línea recta y por calles

| | Línea recta | Por calles |
|---|---|---|
| Peso de cada arista | Fórmula de Haversine: distancia «a vuelo de pájaro» sobre la esfera terrestre (R = 6.371 km), al metro | Ruta más rápida en coche (OSRM sobre OpenStreetMap) |
| Grafo | completo **no dirigido**: d(i,j) = d(j,i) | completo **dirigido**: d(i,j) ≠ d(j,i) (sentidos únicos, puentes). Sus aristas con sentido se llaman *arcos* |
| Ciclos hamiltonianos posibles | (n−1)!/2 | (n−1)! |
| 2-opt | coste incremental | coste completo (el tramo invertido cambia de sentido) |
| Kruskal | ≤ 2 × óptimo garantizado | arista {i,j} = min(d(i,j), d(j,i)); sigue siendo cota inferior, sin garantía 2× |
| Coincide con SageMath | **sí** (17,245 / 20,738 / 12,136 / 21,246 km) | no: es otra matriz |

OSRM calcula caminos mínimos en el grafo dirigido de calles con una versión acelerada de
Dijkstra. Es la ampliación que propone la memoria.

## 5. Para el día de la exposición

- **Rutas por calles:** dependen del servidor público de OSRM, que es de demostración: funciona
  sin cuenta, pero no garantiza estar siempre disponible. Si no responde, la app avisa y vuelve
  sola a línea recta. Seguro barato: la víspera recorre la demo en modo *Por calles*, pulsa **Caché de rutas** y
  copia el `cache-osrm.json` en `web/`. Así esas rutas salen aunque el servidor no responda.
- **Fondo del mapa:** lo sirve OpenStreetMap y necesita conexión, porque sus normas no permiten
  guardarlo para usarlo sin Internet. Sin conexión, las rutas y los puntos se ven igual, pero
  sobre fondo gris.

## 6. Licencias

- **Esta app:** AGPL-3.0 (ver `LICENSE`).
- **Leaflet:** BSD-2.
- **OSRM:** BSD-2.
- **Datos de OpenStreetMap:** ODbL. Se pueden usar libremente citando «© OpenStreetMap»; la cita
  ya sale en la esquina del mapa, junto a «rutas: OSRM».
- **Fondo del mapa:** se usa el servidor de OpenStreetMap con tráfico bajo y atribución, como piden sus normas.

## 7. Comprobar los algoritmos

```bash
node comprobar.js
```

Comprueba:

- **Ruta por defecto:** 17,245 / 20,738 / 12,136 / 21,246 km.
- **Contraejemplo:** 13,421 frente a 13,278 km.
- **Grafos dirigidos:** 30 aleatorios contra la fuerza bruta.

## 8. Guion de la demo

1. **Ruta por defecto**, en línea recta, con el vecino más cercano: se ve la vuelta larga desde Los Bermejales (9).
2. **Vecino + 2-opt → Ver paso a paso**: los intercambios, hasta 17,245 km, que es el óptimo.
3. **Kruskal → Ver paso a paso**: el árbol (12,136 km, cota inferior), la ida y vuelta y los atajos (21,246 km).
4. **Contraejemplo**, 2-opt paso a paso: se queda en 13,421 km, aunque el óptimo es 13,278 km.
5. **Ruta por defecto → Por calles**: la misma furgoneta por calles reales. El grafo pasa a ser
   dirigido, los km suben y el orden puede cambiar. Aquí se habla de Dijkstra y de las empresas de paquetería.
6. **Aleatorias con 20**: el exacto se desactiva por el número de ciclos posibles.