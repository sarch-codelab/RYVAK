# Auditoría de rendimiento — 27/12/2026

Esta revisión separa tres cosas que a menudo se mezclan: lo que se transfiere al abrir la web, el heap de JavaScript del navegador y la RAM/CPU total de un chat activo. El heap no es la RAM completa del proceso y un bundle comprimido no predice por sí solo los FPS.

## Medición reproducible de la compilación de producción

Se construyó la aplicación con `npm run build` y se comprimieron los JavaScript emitidos con gzip nivel 9. Estas cifras son de artefactos locales de producción; la transferencia real puede ser menor con Brotli y depende de caché/red.

| Recurso | Antes de esta revisión | Ahora | Efecto |
| --- | ---: | ---: | --- |
| Entrada JavaScript de la app | 799.8 KiB raw / 224.6 KiB gzip | 437.5 KiB raw / 133.1 KiB gzip | **-91.5 KiB gzip (-41%)** en la ruta crítica |
| Chunk diferido de Supabase | incluido en la entrada | 232.1 KiB raw / 60.8 KiB gzip | se descarga al resolver una sesión/usar backend |
| Vistas y voz bajo demanda | incluidas en la entrada | 0.3–9.4 KiB gzip por vista; voz 12.0 KiB gzip | se descargan únicamente al abrirlas |
| CSS | 69.8 KiB raw / 12.5 KiB gzip | 69.8 KiB raw / 12.5 KiB gzip | no es el problema principal |

La mejora se compone de dos cambios seguros: `vite.config.ts` deja que la web separe `@supabase/supabase-js`, y React carga Ajustes, Voz, Música, miembros y las vistas secundarias solo al abrirlas. `npm run build:standalone` usa el modo `standalone` y conserva un único JS para que `preview.html` siga funcionando desde `file://`.

No se ha eliminado el SDK ni las pantallas: una sesión autenticada solicitará Supabase y cada función pedirá su propio chunk al abrirse. Por ello el ahorro principal es de descarga, parseo y compilación **antes del primer render/interacción**, no una promesa falsa de que una sesión completa use 91.5 KiB menos para siempre.

### Archivos grandes que no forman parte de la carga crítica normal

El directorio de producción completo contiene unos 5.1 MiB raw porque incluye recursos bajo demanda:

- dos pistas WAV de 1.26 MiB cada una, cargadas solo al activar el reproductor;
- imágenes decorativas de hasta 335 KiB;
- el tono de llamada y otros audios opcionales.

No deben sumarse al primer arranque si el usuario no abre esas funciones. Aun así, WAV es poco eficiente para web: al revisar el reproductor conviene exportar una versión Opus/AAC y conservar WAV solo cuando haga falta por compatibilidad.

## Lo que ya limita memoria y repintado

- `MessageList` pinta 30 mensajes inicialmente; el modo máximo los limita a 20. El contenedor usa contención de layout/pintura.
- El modo de rendimiento quita `backdrop-filter`, blur, sombras y animaciones; es el ajuste correcto para GPU integrada o móviles modestos.
- El reproductor no crea el elemento `Audio` ni pide audio hasta que se usa.
- La presencia, WebRTC y el medidor de micrófono no se inician hasta abrir voz.
- El medidor de voz calcula y publica niveles a 20 Hz, no a cada frame de pantalla: el audio no cambia, pero se evitan FFT y renders React innecesarios.
- El selector ofrece tres perfiles explícitos: **Máxima potencia** (todos los efectos), **Normal** y **Alto rendimiento** (sin blur/animaciones decorativas y con menos nodos). Las preferencias anteriores se migran sin perder la elección equivalente.

Eso hace que una conversación corta no se comporte como un cliente de escritorio grande que mantiene muchas vistas, canales y media activos simultáneamente.

## Riesgos que sí crecerán con el uso

| Prioridad | Hallazgo | Coste potencial | Acción recomendada |
| --- | --- | --- | --- |
| Alta | El store global notifica a todos sus consumidores por cada mutación. `App` se suscribe al estado entero, por lo que un mensaje nuevo puede reconciliar barras laterales y vistas no afectadas. | CPU y trabajo de React cuando hay chat activo. | Añadir selectores estables a `useSyncExternalStore`, y memoizar filas/vistas que no cambian. Medir renderizaciones con React Profiler antes y después. |
| Alta | Los mensajes antiguos que se solicitan se anteponen al array y el estado completo se serializa a `localStorage`. El DOM está paginado, pero la caché JS y `JSON.stringify` no tienen un límite por conversación. | Heap, GC y picos de CPU con historiales largos. | Mantener una caché LRU/presupuesto de mensajes por conversación; no persistir el historial remoto completo en cada evento. Conservar cursores para pedir historial de nuevo. |
| Media | El medidor de voz calcula niveles en cada `requestAnimationFrame` y actualiza estado React local en cada frame. | CPU/batería mientras el panel de voz está abierto. | Publicar cambios con umbral y a 15–30 Hz; mantener el análisis Web Audio, pero no obligar a React a reconciliar 60 veces por segundo. |
| Media | Pantallas poco frecuentes (ajustes, LFG, perfil, torneos, seguridad y voz) se importan de forma estática. | Parseo/compilación inicial mayor de lo necesario. | Cargarlas con `React.lazy` + `Suspense`, empezando por voz y ajustes; verificar navegación, pruebas y caché. |
| Media | La fuente se obtiene desde Google Fonts por `@import`. | Una conexión externa adicional, variación de FCP y privacidad/caché fuera de control. | Autoalojar WOFF2 subset o usar la pila de sistema en la primera carga. |
| Baja | Imágenes decorativas y efectos de blur. | GPU y bytes solo en ciertas vistas. | Mantenerlos bajo demanda y usar `data-perf=max`; ofrecer recursos WebP/AVIF cuando se reexporten. |

## Qué falta medir en un navegador real

El repositorio ya ofrece `PerformanceView` y `/api/rendimiento` para heap JS, nodos, listeners, FCP e interacción. Esta revisión no inventa nuevas cifras de RAM/FPS: el Chromium disponible en este contenedor no puede iniciarse porque falta `libnspr4.so`.

Antes de comparar con Discord hay que ejecutar el mismo guion, con perfil limpio y tres repeticiones, en una máquina concreta:

1. Abrir `/app/` sin sesión y con una sesión real; registrar transferencias, FCP, LCP, heap JS, nodos y listeners.
2. Abrir un canal con 30, 500 y 5,000 mensajes cargados; registrar heap, duración de tareas largas y FPS al hacer scroll.
3. Dejar la pestaña cinco minutos en reposo y luego en un canal de voz con 1 y 4 participantes; registrar CPU del proceso, heap y batería/energía del sistema.
4. Repetir con modo equilibrado y máximo, escritorio y móvil real. Comparar solo números tomados en el mismo equipo, navegador, red y situación de caché.

`performance.memory`/`jsHeapMb` es útil para tendencias en Chromium, pero **no** es la RAM total: no incluye de forma completa el renderer, imágenes decodificadas, GPU, audio ni procesos auxiliares.

## ¿Rust haría más ligera la aplicación?

No como sustituto de React, CSS, DOM, WebRTC o el navegador. La mayor parte de los costes identificados aquí son nodos/renderizados, serialización de estado, descargas, efectos visuales y media del propio navegador. Reescribirlos en Rust no elimina esos costes y añadiría un archivo WASM, tiempo de compilación/arranque, puentes JS↔WASM y complejidad de depuración.

Rust/WASM solo debe considerarse tras perfilar un cálculo puro que ya aparezca como cuello de botella, por ejemplo procesamiento local intensivo de audio, una transformación de imagen o un algoritmo de búsqueda/ordenamiento grande. Debe ejecutarse en un Worker, con una medición antes/después que compense el peso de WASM. Para el caso actual, las optimizaciones web de esta auditoría tienen una relación beneficio/riesgo mucho mayor.

En el servidor es otro debate: un SFU o trabajo de media puede beneficiarse de implementaciones nativas/Rust bajo carga real. Eso no reduce por sí solo la RAM del navegador; se decide con métricas de CPU, latencia y concurrencia del servidor.

### Otros lenguajes: dónde sí encajan

| Tecnología | Cuándo tendría sentido | Decisión actual |
| --- | --- | --- |
| **Rust/WASM** | Cálculo puro pesado en un Worker (audio, imagen, búsqueda local) ya confirmado por un perfil | No añadir todavía: no hay cuello de botella de ese tipo medido. |
| **Rust nativo** | SFU, transcodificación o servicios de media con CPU alta y concurrencia real | Evaluar solo al escalar voz; no sustituye WebRTC del navegador. |
| **Go** | Servicios HTTP o workers concurrentes sencillos fuera de Supabase | No aporta reducción de consumo al cliente hoy. |
| **Elixir/Phoenix** | Presencia/mensajería masiva con muchos sockets propios | Solo para una futura plataforma realtime propia; Supabase cubre la etapa actual. |
| **Web Workers con TypeScript** | Mover una tarea pesada sin bloquear la interfaz | Es la primera alternativa si aparece trabajo caro: conserva el stack y evita un WASM prematuro. |
