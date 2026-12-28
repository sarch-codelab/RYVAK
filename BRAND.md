# Marca RYVAK

Cómo se conserva el logo para que cualquier cambio futuro no rompa su
identidad ni introduzca una segunda versión del trazado.

---

## El logo

El wordmark de **RYVAK** tiene dos piezas con color propio:

| Pieza             | Color                 | Hereda color        |
| ----------------- | --------------------- | ------------------- |
| Letras            | gris claro            | Sí (`currentColor`) |
| Triángulo de la A | verde ácido `#A3F51E` | No, fijo            |

La proporción del lienzo es 1200×164 (7.3:1). El símbolo puede funcionar sin
el nombre, pero el wordmark no se sustituye por una tipografía parecida.

## Fuente canónica

`src/assets/brand/wordmark.svg` es la fuente de verdad del wordmark. Contiene
los trazados vectoriales finales, se ve nítido a cualquier tamaño y permite
que las letras hereden el color del contenedor.

`src/app/components/brand/wordmarkPaths.ts` se genera desde ese SVG para
incrustar los mismos paths en React sin una petición adicional:

```bash
npm run gen:logo
# alias equivalente
npm run logo
```

El PNG `src/assets/brand/wordmark.png` se conserva como referencia visual del
arte original; no participa en la aplicación ni es la fuente de generación.
El proyecto dejó de rasterizarlo durante el desarrollo: hacerlo requería una
cadena de dependencias sin una actualización segura disponible. Mantener el
SVG revisado como fuente canónica elimina esa dependencia sin cambiar el logo
que se entrega.

## Contrato del SVG

Para que el generador y la aplicación puedan consumir el archivo, el SVG debe
conservar:

- un path de letras con `fill="currentColor"`;
- un path del triángulo con `fill="#A3F51E"`;
- `transform="translate(x y)"` en el path del triángulo para colocarlo dentro
  del lienzo;
- `fill-rule="evenodd"` en ambos paths, para preservar los huecos interiores
  de las letras.

El generador lee la posición real de `translate(x y)`, así que no hay que
editar coordenadas TypeScript a mano. Si falta una de esas piezas, termina con
error en lugar de producir un logo incompleto.

## Comprobaciones que evitan regresiones

- `npm run gen:logo` rechaza el viejo trazado invertido que pintaba un marco
  completo con las letras como huecos.
- `src/app/components/brand/logo.test.ts` comprueba que los paths usados por
  React coinciden carácter por carácter con `wordmark.svg` y que el trazado no
  es el marco invertido.

## Dónde se usa

| Sitio                      | Forma               | Por qué                                       |
| -------------------------- | ------------------- | --------------------------------------------- |
| Nav y footer de la landing | SVG inline          | Hereda `currentColor`, cambia con el tema     |
| App: `LogoWordmark`        | SVG inline en React | Un solo elemento, sin petición extra          |
| App: `LogoMark`            | PNG                 | Es el símbolo; ya existe en tamaños adecuados |
| Iconos PWA                 | PNG                 | Requisito del manifiesto                      |

## Reglas

- **No escribir “RYVAK” con Space Grotesk** para representar el logo. Esa es
  la tipografía de la interfaz, no la del logotipo.
- **No deformar**: el CSS usa `width: auto` con una altura fija.
- **El símbolo funciona sin el nombre**. Por eso `LogoMark` nunca lleva texto
  pegado.
- **El triángulo no cambia de color.** Es el acento de la marca.

## Si el logo cambia

1. Exportar o crear el nuevo vector y reemplazar
   `src/assets/brand/wordmark.svg`.
2. Mantener el contrato de los dos paths descrito arriba. Ajustar el
   `translate(x y)` del triángulo en el SVG si se movió.
3. Ejecutar `npm run logo` para actualizar `wordmarkPaths.ts`.
4. Ejecutar `npm test` y comprobar el logo sobre fondos claro y oscuro antes
   de commitear.
