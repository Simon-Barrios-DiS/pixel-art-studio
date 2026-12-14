# Pixel Art Studio

Aplicación de **escritorio** (Windows) para:

- Cargar una **foto** y extraer automáticamente una **paleta lógica de 16 colores**.
- Dibujar sobre una **cuadrícula de tamaño variable** (4×4 hasta 128×128).
- Generar un **boceto automático** desde la foto y retocarlo a mano.
- **Tijeras** estilo Paint: recortar un fragmento (cuadrado o forma abstracta) y moverlo por separado.
- **Planillas reutilizables**: guarda un boceto y cárgalo como base para otras fotos.
- **Paleta completable**: si la foto da menos de 16 colores, añade los que falten.
- **Margen decorativo** fuera de la cuadrícula: se guarda en el proyecto pero **no se exporta**.
- **Editar cada color** de la paleta, con tonos similares de la foto y un tono medio calculado.
- **Exportar** el resultado como PNG (con diálogo nativo "Guardar como…").

Stack: **Electron + React + Vite + TypeScript**.

---

## Requisitos

- Node.js 18 o superior (probado con Node 26).
- npm.

## Instalación

```bash
cd "C:\Users\Simon Barrios\proyectos\pixel-art-app"
npm install
```

## Ejecutar en desarrollo

```bash
npm run dev
```

Esto abre la ventana de la app con recarga en caliente.

## Verificar tipos / compilar

```bash
npm run typecheck   # revisa TypeScript
npm run build       # compila main, preload y renderer a ./out
```

## Generar el .exe (instalador + portable)

```bash
npm run package
```

Los artefactos se generan en `./release`:

- `Pixel Art Studio Setup x.y.z.exe` — instalador (NSIS).
- `Pixel Art Studio x.y.z.exe` — ejecutable **portable** (un solo archivo, sin instalar).

> Nota: la primera vez tarda unos minutos mientras `electron-builder` descarga el runtime de Electron.

---

## Cómo se usa

1. **Abrir foto** (barra superior o recuadro "Abrir foto"). Se extrae la paleta de 16 colores.
2. Elige **tamaño de cuadrícula** (chips 16/32/48/64 o ancho/alto personalizado).
3. Pinta con las herramientas:
   - **Pincel**: clic izquierdo pintando el color seleccionado; arrastra para trazar.
   - **Borrar**: o clic derecho en cualquier herramienta.
   - **Relleno**: rellena una zona conectada.
   - **Cuentagotas**: toma el color de una celda.
   - **Tijeras**: recorta y mueve un fragmento (ver abajo).
4. Opcional: **Auto-boceto desde foto** rellena el dibujo mapeando cada celda al color de paleta más cercano.
5. Opcional: sube la **opacidad de referencia** para ver la foto bajo la cuadrícula y calcar.
6. **Mover dibujo**: las flechas de la barra lateral desplazan el dibujo 1 celda; con **Shift** se mueve 8 celdas (una sección).
7. **Exportar PNG** abre el diálogo nativo para guardar la imagen. El PNG contiene solo la cuadrícula interior: **el margen no se exporta**.

### Tijeras (recortar y mover)
1. Elige la herramienta **Tijeras** y el tipo de corte: **Cuadrado** o **Abstracta** (lazo libre).
2. Arrastra sobre el lienzo para delimitar el fragmento. Al soltar, los píxeles se **separan** del dibujo.
3. Arrastra el fragmento flotante para colocarlo donde quieras. Para precisión, usa las **flechas del teclado** o la cruz de **Mover recorte**: 1 celda por pulsación y **Shift = 8 celdas**.
4. **Haz clic fuera del fragmento** (en el lienzo o en la zona vacía) para colocarlo. También puedes usar **Colocar (Enter)** o **Cancelar (Esc)**.
- El tipo de corte y la prioridad se pueden cambiar incluso con un fragmento flotante.

### Prioridad al pegar el recorte
Cuando el fragmento se coloca sobre dibujo ya existente, eliges quién manda con los chips de la sección Tijeras:
- **Recorte encima** (por defecto): el fragmento tapa los píxeles que haya debajo.
- **Dibujo encima**: el dibujo existente se conserva y el fragmento solo **rellena los huecos** (celdas vacías).
- La prioridad se puede cambiar en cualquier momento antes de colocar el fragmento.

### Margen decorativo
- Elige 0, 2, 4 u 8 celdas de margen en la sección "Margen".
- Sirve para dibujar detalles fuera de la cuadrícula (sombras, adornos…) y **se guarda con el dibujo**.
- Al exportar, ese margen **se recorta y desaparece**; la interfaz lo indica con el recuadro punteado y el aviso amarillo.
- Al cambiar el tamaño de la cuadrícula o el margen, el contenido del margen se reinicia (solo se conserva la zona interior).

### Planillas personalizadas
- En la sección **Planillas**, escribe un nombre y pulsa **"Guardar dibujo como planilla"**.
- Se guarda la zona interior de la cuadrícula (sin el margen decorativo), junto con el tamaño y la paleta usada.
- La biblioteca se guarda en disco, en `%APPDATA%\Pixel Art Studio\templates.json`, y persiste entre sesiones.
- **Cargar** una planilla reemplaza el dibujo actual y ajusta la cuadrícula a su tamaño. La carga se puede deshacer.
- Los colores de la planilla se **adaptan a la paleta actual**: cada color se sustituye por el más cercano en Lab, para que la planilla funcione con fotos distintas.
- Si la planilla tiene el mismo tamaño que la cuadrícula actual, se conserva el contenido del margen; si cambia el tamaño, el margen se reinicia.
- El botón **×** elimina una planilla de la biblioteca (pide confirmación).

### Reemplazar colores de la paleta desde la foto
- La **foto original** queda siempre visible en la barra lateral y es **clicable**.
- Selecciona un color de la paleta, pulsa **"Reemplazar color desde la foto"** y haz clic sobre la foto: ese píxel sustituye el color seleccionado. Todos los píxeles que lo usaban se actualizan.
- La acción es reversible con **Deshacer**.

### Editar un color individualmente
- Selecciona una casilla de la paleta. En el editor de color puedes:
  - elegir un color con el **selector nativo** o escribiendo su **hex**;
  - pulsar un **tono similar de la foto** (se muestran hasta 6 tonos cercanos en Lab);
  - pulsar el **punto medio**: el promedio RGB de esos tonos similares, calculado a partir de sus valores hexadecimales.
- El cambio se aplica a toda la obra (los píxeles que usaban ese índice) y es **reversible con Deshacer**.
- Si la paleta está ordenada por **Hex**, al cambiar un color se reordena y los píxeles se remapean para que el dibujo no cambie.

### Completar la paleta hasta 16
- Si la foto no usó 16 colores (por ejemplo, quedó en 13), verás el botón **"Añadir color"** y el contador `13/16`.
- Cada pulsación añade un color nuevo, lo deja seleccionado y lo ordena según el modo activo (lógico o hex).
- Edítalo enseguida con el **selector nativo**, el campo **hex**, un **tono similar** o el **punto medio**.
- Añadir colores es reversible con **Deshacer** y se detiene al llegar a 16.

### Orden de la paleta
- **Lógico**: agrupa grises y matices.
- **Hex: blanco→negro**: ordena por código hexadecimal, con `#FFFFFF` primero y `#000000` último.
- Al reordenar, los píxeles se remapean para que el dibujo **no cambie de aspecto**.

### Deshacer / Rehacer
- Botones ↶ / ↷ en la barra superior.
- Atajos: **Ctrl+Z** deshacer, **Ctrl+Y** o **Ctrl+Shift+Z** rehacer.
- Cada trazo, relleno, cambio de tamaño, auto-boceto, vaciado, desplazamiento, recorte/colocación, reemplazo de color o reordenación de paleta es un paso de historial.

### Zoom
- Botones flotantes **− / % / +** en la esquina del lienzo; pulsa el porcentaje para **ajustar a pantalla**.
- **Ctrl + rueda del ratón** hace zoom hacia el cursor.
- Al ampliar, mantén **Espacio + arrastrar** para recorrer el dibujo.

---

## Estructura del proyecto

```
src/
  main/index.ts          Proceso principal de Electron (ventana + IPC de PNG y planillas)
  preload/index.ts       Puente seguro (contextBridge) para PNG y planillas
  renderer/
    index.html
    src/
      main.tsx           Punto de entrada de React
      App.tsx            Interfaz, estado y acciones
      components/
        PixelCanvas.tsx  Lienzo (2 capas + margen), herramientas, tijeras, zoom, pan, overlay de foto
        PhotoPanel.tsx   Foto siempre visible + selector de color desde la imagen
      lib/
        color.ts         sRGB <-> Lab, HSL, orden lógico de paleta
        quantize.ts      Extracción de paleta (median cut + k-means en Lab)
        image.ts         Carga de archivo y reescalado a ImageData
        grid.ts          Modelo de cuadrícula, resize, margen, flood fill, auto-boceto, selección
        templates.ts     Lectura/guardado de planillas y validación del formato
      styles.css
electron.vite.config.ts
package.json
```

## Cómo añadir nuevas funciones

1. **Lógica pura** (algoritmos, colores) → `src/renderer/src/lib/`.
2. **Componentes de UI** → `src/renderer/src/components/`.
3. **Estado/acciones** → `App.tsx` (o extrae un hook si crece).
4. **Capacidades nativas** (guardar/abrir archivos del sistema) → añade un `ipcMain.handle` en `src/main/index.ts` y expón la función en `src/preload/index.ts`; declara su tipo en `src/renderer/src/env.d.ts`.
