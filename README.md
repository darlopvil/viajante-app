# Problema del viajante — app web (v1.7)

Grupo L · MATI · Universidad de Sevilla · Curso 2026/27

Una furgoneta sale de un almacén, reparte paquetes por Sevilla y vuelve. La app dibuja la ruta
que propone cada algoritmo y compara sus kilómetros con el óptimo. Todo el cálculo se hace en el
navegador; el servidor solo entrega los archivos.

```
viajante-app/
├── web/                        página (HTML + JS + Leaflet, unos 260 KB)
│   └── config.js               configuración
├── docker-compose.yml.example  nginx que sirve la web
├── nginx.conf                  configuración de nginx
├── comprobar.js                pruebas de los algoritmos
└── LICENSE                     AGPL-3.0
```

## Instalación

### En local

```bash
python3 -m http.server 8090 -d web
```

Abre `http://localhost:8090`. No abras `index.html` con doble clic: OpenStreetMap rechaza
las peticiones del mapa que llegan desde `file://`.

### En un servidor, con Docker

```bash
cp docker-compose.yml.example docker-compose.yml
docker compose up -d      # http://IP:8090
docker compose down       # para retirarla
```

Las rutas por calles se piden al servidor público de OSRM, así que solo hace falta conexión a
Internet.

### Configuración (`web/config.js`)

| Opción | Descripción |
|---|---|
| `DISTANCIA_INICIAL` | `'recta'` (como SageMath) o `'calles'`: modo con el que se abre la página. |
| `OSRM_URLS` | Servidores de rutas por calles, en orden de preferencia. Por defecto, el público de demostración. |

## Uso

El botón **i** (arriba a la derecha) abre una ventana con este mismo resumen.

### 1 · Escenario

Solo hay un escenario activo a la vez: el botón oscuro.

| Botón | Descripción |
|---|---|
| **Ruta por defecto** | Caso de la memoria y de SageMath: almacén en la Cartuja + 9 entregas. |
| **Contraejemplo** | 4 entregas en las que, en línea recta, 2-opt no llega al óptimo (ver [Contraejemplo](#contraejemplo)). |
| **Vaciar** | Deja solo el almacén para añadir paradas a mano. |
| **Aleatorias [n]** | Genera n entregas al azar por Sevilla. Al cambiar el número se genera otro reparto. |

- **Ruta por defecto y Contraejemplo:** al mover, añadir o borrar una de sus paradas, el botón se
  apaga, porque los km dejan de coincidir con la memoria.
- **Al pinchar en el mapa:**
  - *Añadir entrega*: cada clic añade una parada.
  - *Mover almacén*: el clic recoloca el almacén.
- **Distancias:** *Línea recta* o *Por calles* (ver [Línea recta y por calles](#línea-recta-y-por-calles)).
- **Paradas en el mapa:** se mueven arrastrándolas y se borran con clic derecho. El almacén
  (cuadrado rojo, número 0) no se puede borrar.
- **Paradas (n):** despliega la lista, donde se puede cambiar el nombre de cada parada o borrarla (✕).
  - El número solo identifica la parada; el orden de reparto lo decide cada algoritmo.
  - Las paradas no se pueden reordenar: renumerar los vértices da un grafo isomorfo, con los
    mismos arcos y pesos, y cada algoritmo encontraría la misma ruta.

### 2 · Algoritmo

- **Tarjetas de algoritmo:** vecino más cercano, vecino + 2-opt, Kruskal ida y vuelta y exacto. La
  elegida se dibuja en el mapa con su color. El exacto se desactiva con más de 11 entregas en
  línea recta o más de 10 por calles.
- **Dibujar el árbol mínimo:** superpone el árbol generador mínimo (gris oscuro discontinuo) sobre
  la ruta elegida, también en el paso a paso. Las aristas del árbol que coinciden con la ruta se
  ven como rayas sobre la línea de color. Es la cota inferior y su fila aparece siempre en la tabla.
- **Tarjeta de resultado:** km, % sobre el óptimo, tiempo de cálculo, minutos de conducción (solo
  por calles) y orden de visita completo.
- **Ver paso a paso:** reproduce el algoritmo decisión a decisión, con una explicación en cada paso.
  - **Controles:** ◀ y ▶▶ retroceden y avanzan; ▶ reproduce los pasos solos; ✕ sale.
  - **2-opt:** las aristas que se quitan salen en rojo.
  - **Kruskal:** muestra el árbol arista a arista, después la ida y vuelta y por último los atajos.

### 3 · Datos

- **Copiar tabla:** copia la tabla comparativa para pegarla en Word o en una hoja de cálculo.
- **Puntos (CSV)** y **Matriz (CSV):** descargan las coordenadas y las distancias en metros, para
  usar los mismos pesos en SageMath.
- **Caché de rutas:** descarga las rutas por calles ya consultadas (ver [Sin conexión](#sin-conexión)).

### Mapa

- **Ruta:** línea de color con flechas de sentido. Al pasar el ratón por un tramo se muestra cuál es,
  por ejemplo «Tramo 5 de 10: Nervión (4) → Prado (7) · 1,234 km».
- **Tramo de vuelta al almacén:** discontinuo.
- **Carriles (por calles):** cada tramo se desplaza a su derecha. Si la furgoneta pasa dos veces por
  la misma calle, una en cada sentido, se ven dos líneas paralelas con flechas opuestas.
- **Enganche a la calle (por calles):** una línea de puntos gris une cada parada con la calle donde
  la engancha OSRM. Pasa con las paradas situadas dentro de un edificio, como el almacén, que está
  dentro de la Escuela de Ingeniería de la Cartuja.
- **Comparación de métodos:**
  - Cada fila es un método, con sus km, su % sobre el óptimo y su tiempo. Al pulsar una fila se
    dibuja ese método.
  - La última fila es el árbol mínimo.
  - Si el exacto no es viable, los porcentajes se calculan sobre la cota del árbol.
  - El botón – pliega la tabla.
- **⤢:** encuadra todas las paradas.
- **Botón de capas:** cambia el fondo entre gris y color.

## Contraejemplo

Con la ruta por defecto en línea recta, 2-opt termina justo en el óptimo (17,245 km), pero eso no
ocurre siempre.

El contraejemplo usa el almacén y cuatro entregas: Alameda, Macarena, Triana y Reina Mercedes
(identificadores 0, 1, 2, 4 y 8 de la memoria). En línea recta, 2-opt termina en **13,421 km** y el
exacto encuentra **13,278 km**. Ningún intercambio de dos aristas mejora la ruta de 2-opt: es un
**óptimo local**, pero no el global. Por eso hace falta un método exacto como referencia (sección 5
de la memoria).

El contraejemplo depende de la matriz de distancias. **Por calles** los pesos son otros y, con
estas cinco paradas, 2-opt sí llega al óptimo. Las dos rutas son idénticas, así que también
coinciden los minutos de conducción. Para buscar un contraejemplo por calles, usa *Aleatorias* en
ese modo hasta que la fila de 2-opt quede por encima de la del exacto.

## Línea recta y por calles

| | Línea recta | Por calles |
|---|---|---|
| Peso de cada arista | Fórmula de Haversine: distancia «a vuelo de pájaro» sobre la esfera terrestre (R = 6.371 km), redondeada al metro | Ruta más rápida en coche (OSRM sobre OpenStreetMap) |
| Grafo | Completo **no dirigido**: d(i,j) = d(j,i) | Completo **dirigido**: d(i,j) ≠ d(j,i) por sentidos únicos y puentes. Sus aristas con sentido se llaman *arcos* |
| Ciclos hamiltonianos | (n−1)!/2 | (n−1)! |
| 2-opt | Coste incremental | Coste completo: el tramo invertido cambia de sentido |
| Kruskal | ≤ 2 × óptimo garantizado | Arista {i,j} = min(d(i,j), d(j,i)): sigue siendo cota inferior, sin garantía 2× |
| Coincide con SageMath | **Sí** (17,245 / 20,738 / 12,136 / 21,246 km) | No: es otra matriz |

OSRM calcula caminos mínimos en el grafo dirigido de calles con una versión acelerada de Dijkstra.

## Sin conexión

- **Rutas por calles:** dependen del servidor público de OSRM, que es de demostración y no garantiza
  disponibilidad.
  - Si no responde, la app avisa y vuelve a línea recta.
  - Para tener las rutas sin el servidor: recorre los escenarios en modo *Por calles*, pulsa
    **Caché de rutas** y copia el archivo `cache-osrm.json` en `web/`.
- **Fondo del mapa:** lo sirve OpenStreetMap y necesita conexión; sus normas no permiten guardarlo
  para uso sin Internet. Sin conexión, las rutas y los puntos se ven sobre fondo gris.

## Pruebas

```bash
node comprobar.js
```

Comprueba:

- **Ruta por defecto:** 17,245 / 20,738 / 12,136 / 21,246 km.
- **Contraejemplo:** 13,421 frente a 13,278 km.
- **Grafos dirigidos:** 30 grafos aleatorios contra la fuerza bruta.

## Licencias

- **Esta app:** AGPL-3.0 (ver `LICENSE`).
- **Leaflet:** BSD-2.
- **OSRM:** BSD-2.
- **Datos de OpenStreetMap:** ODbL, con la atribución «© OpenStreetMap» visible en el mapa.
- **Teselas:** servidor de OpenStreetMap, usado según sus normas (tráfico bajo y atribución).