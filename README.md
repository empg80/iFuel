<p align="center">
  <img src="docs/screenshots/hero.png" alt="iFuel · Overlay de combustible y estrategia para iRacing" width="100%">
</p>

<p align="center"><b>Español</b> · <a href="README.en.md">English</a></p>

# iFuel · Overlay de combustible y estrategia para iRacing

iFuel es una aplicación de escritorio para Windows que lee la telemetría de iRacing y te la muestra donde la necesitas: un **overlay** sobre el juego, un **pitboard** en una segunda pantalla, una **retransmisión estilo TV** para tus directos y un **analizador de vueltas** a partir de tus archivos `.ibt`. Todo funciona en local: sin cuentas, sin servicios externos.

Hecho por [Racing Day](https://www.youtube.com/@RacingDaySimracing) (simracing, carreras y directos en español). ¿Dudas, ideas o quieres enseñar tus ajustes? Únete al [Discord](https://discord.gg/eFJdPbFxGN).

> **Estado: estable.** Descarga la última en [Releases](https://github.com/empg80/iFuel/releases) y cuéntanos qué falla (ver [Informes de sesión](#informes-de-sesión)). ¿Necesitas ayuda? Ver [Soporte y comunidad](#soporte-y-comunidad).

---

## Contenido

- [Instalación](#instalación)
- [Primeros pasos](#primeros-pasos)
- [Los tres layouts](#los-tres-layouts)
- [Widgets](#widgets)
- [Pit Clear Air](#pit-clear-air)
- [OBS y retransmisión](#obs-y-retransmisión)
- [Análisis de vueltas (.ibt)](#análisis-de-vueltas-ibt)
- [Spotter](#spotter)
- [Privacidad y seguridad](#privacidad-y-seguridad)
- [Informes de sesión](#informes-de-sesión)
- [Soporte y comunidad](#soporte-y-comunidad)
- [Desarrollo](#desarrollo)
- [Hoja de ruta](#hoja-de-ruta)
- [Créditos y licencia](#créditos-y-licencia)

---

## Instalación

**Requisitos:** Windows 10/11 de 64 bits e iRacing en el mismo equipo. No necesitas instalar Node.js ni nada más.

**Instalador (recomendado):** descarga `iFuel-Setup-<versión>.exe` desde [Releases](https://github.com/empg80/iFuel/releases), ejecútalo y deja la carpeta por defecto (instalación solo para tu usuario). La versión instalada se actualiza sola.

**Portable:** descarga `iFuel-<versión>-win-x64.zip`, extráelo en una carpeta tuya (por ejemplo `C:\Programas\iFuel`) y ejecuta `iFuel.exe`. La versión portable solo te avisa de las novedades.

Windows puede mostrar el aviso de **SmartScreen** («Windows protegió su PC») porque la aplicación aún no está firmada. Pulsa **Más información → Ejecutar de todos modos**. Puedes comprobar la integridad del zip con el SHA-256 que se publica en cada release.

> **Aviso Windows 11:** si «Control inteligente de aplicaciones» bloquea el instalador (los ejecutables aún no están firmados), hay que desactivarlo en Seguridad de Windows → Control de aplicaciones y navegador. Estamos tramitando la firma digital para evitarlo.

---

## Primeros pasos

1. Abre iFuel. Verás la ventana principal con el menú: **Widgets · Pantalla y posición · Replay / retransmisión · Spotter · OBS: copiar URL de widget · Avanzado · Prueba BETA**.
2. Arranca iRacing y sal a pista. Mientras no haya datos, los widgets muestran «Waiting for iRacing data…».
3. En **Pantalla y posición** elige en qué monitor va el overlay (normalmente el del juego).
4. Pulsa **Ctrl+Shift+L** para entrar en modo edición, arrastra los widgets donde quieras y vuelve a pulsarlo para bloquearlos (a partir de ahí el overlay no estorba al ratón).
5. **Ctrl+Shift+H** oculta o muestra el overlay. El icono de la bandeja del sistema tiene el menú completo.

Las posiciones, escalas y ajustes se guardan solos y no cambian al pasar de un layout a otro.

---

## Los tres layouts

Se cambian desde la ventana principal. Cada layout recuerda su monitor, posición y tamaño.

### Layout libre (overlay sobre el juego)

Ventana transparente, siempre encima y sin capturar el ratón. Cada widget se mueve, se escala y se activa o desactiva por separado. Pensado para el monitor donde ves iRacing. Con el overlay bloqueado, los widgets **solo se ven con el coche en pista** (no en garaje, replay ni menús), para que no tapen nada mientras no corres; se desactiva en *Pantalla y posición → Ocultar widgets fuera del coche*.

**Triple pantalla:** en *Pantalla del overlay → Usar todas las pantallas a la vez* el overlay se extiende por todos los monitores y puedes arrastrar los widgets a las pantallas laterales. Además, el botón flotante **iF** abre un panel para mostrar u ocultar cada widget y bloquear o desbloquear el overlay sin ir a la bandeja del sistema (se puede arrastrar y desactivar).

### Pitboard (segunda pantalla)

Una pantalla de 1280×800 pensada para un monitor pequeño o una tablet junto al volante, con cuatro pestañas:

| Pestaña | Para qué sirve |
| --- | --- |
| **Estrategia** | Tiempos, avisos de bandera, clasificación por clases con neumático, plan de parada con ventana de aire limpio, reglas de la carrera, estado de neumáticos y ajustes del coche (BIAS, TC, ABS). |
| **Dashboard** | Dashboard de volante a pantalla completa: marcha, velocidad, deltas, combustible, temperaturas de neumáticos, tráfico y ajustes. |
| **Planificador** | Planifica carreras endurance: stints, paradas, repostaje y cambios de piloto con varios pilotos. |
| **Análisis** | Análisis de vueltas desde archivos `.ibt` (ver [más abajo](#análisis-de-vueltas-ibt)). |

<p align="center">
  <img src="docs/screenshots/pitboard-strategy.png" alt="Pitboard · Estrategia" width="49%">
  <img src="docs/screenshots/pitboard-planner.png" alt="Pitboard · Planificador" width="49%">
</p>

### Replay / retransmisión

Una ventana propia con la retransmisión estilo TV, ideal para ver replays o para capturarla en OBS. Muestra la torre de posiciones (por fases, con pestañas por clase), la tarjeta del piloto en cámara (velocidad, mejor y última vuelta, neumático y paradas), datos del circuito y meteo, y la ventana se cierra sola al cerrar iFuel.

- **3 diseños:** TV, Ribbon (cinta inferior) y Pylon (torre lateral).
- **6 paletas:** Cian, F1, Verde, Naranja, Mono y una personalizada (fondo y dos acentos).
- **Gap** contra el líder o contra el coche de delante, guías opcionales y velocidad de rotación de la torre.

<p align="center">
  <img src="docs/screenshots/replay-designs.png" alt="Replay: 3 diseños y paletas" width="100%">
</p>

---

## Widgets

<p align="center">
  <img src="docs/screenshots/real-fuel.png" alt="Combustible" height="300">
  <img src="docs/screenshots/demo-standings.png" alt="Standings" height="300">
  <img src="docs/screenshots/real-info-column.png" alt="Meteo y sesión" height="300">
</p>

| Widget | Qué muestra |
| --- | --- |
| **Combustible** | Depósito, consumo por vuelta (última y medias de 2/5/10), vueltas y tiempo restantes, repostaje necesario, parada más temprana (EARLY PIT), número de paradas y stints objetivo. Con ajustes de vuelta mínima, consumo mínimo y vueltas de margen. Un clic alterna entre vista compacta y completa. |
| **Standings** | Clasificación en vivo por clases con número, neumático, iRating, mejor vuelta, gap, stint, última parada, y avisos de PIT, penalización y bandera. En carrera muestra el **SOF** de cada clase y, junto al iRating de cada piloto, la **variación estimada** (+N en verde, −N en rojo) si la carrera acabara ahora; es una estimación, iRacing no publica su fórmula. Nombres en formato «N. Apellido». Ancho fijo para que no baile. |
| **Battle / relative** | Tu posición en clase y los coches delante y detrás en clase y en pista, con huecos y deltas, con color por clase. |
| **Banderas** | Amarilla (distancia y tiempo al incidente), debris y bandera azul (qué coche te dobla y en cuántos segundos). |
| **[Pit clear air](#pit-clear-air)** | Te dice si parar ahora o esperar según el tráfico previsto a la salida de boxes. |
| **Pit helper** | Limitador de velocidad en boxes y aviso de tu box. |
| **Dashboard de volante** | Marcha, velocidad, delta, combustible, neumáticos, tráfico con inicial y apellido del piloto (`#99 K. Palacios`) y ajustes (BIAS, TC1, TC2, ABS, MAP). |
| **Tráfico rápido** | Aviso de la clase más rápida que te alcanza por detrás en carreras multiclase. |
| **Meteo y sesión** | Temperaturas, humedad de pista, viento y pronóstico de lluvia, con tu posición, vueltas y tiempos. |
| **Neumáticos y coche** | Temperatura y desgaste de los neumáticos y ajustes del coche (BIAS, TC, ABS). |
| **Reglas de la carrera** | Paradas obligatorias, tiempo mínimo en boxes y stint máximo, con avisos. |

<p align="center">
  <img src="docs/screenshots/real-dashboard.png" alt="Dashboard de volante" height="220">
  <img src="docs/screenshots/real-battle.png" alt="Battle" height="220">
  <img src="docs/screenshots/real-pit-helper.png" alt="Pit helper" height="110">
  <img src="docs/screenshots/real-pit-clear-air.png" alt="Pit clear air" height="140">
</p>

<p align="center">
  <img src="docs/screenshots/flags.png" alt="Banderas: amarilla, debris y azul" width="45%">
</p>

---

## Pit Clear Air

Es el widget que más nos diferencia: responde a la pregunta clave de una parada, **¿en qué vuelta entro para salir sin tráfico?** Combina el combustible, la ventana de parada y el tráfico previsto en un solo aviso.

<p align="center">
  <img src="docs/screenshots/pit-clear-air-wait.png" alt="Pit clear air: esperar" width="30%">
  <img src="docs/screenshots/pit-clear-air-go.png" alt="Pit clear air: boxes con aire limpio" width="30%">
  <img src="docs/screenshots/pit-clear-air-busy.png" alt="Pit clear air: tráfico" width="30%">
</p>

**Cómo lo calcula**

1. Proyecta dónde saldrías: tu posición en pista menos el tiempo que pierdes en la parada (medido en tus propias paradas, o estimado hasta que haya datos).
2. Hace avanzar al resto de coches a su ritmo durante toda la parada.
3. Cuenta los que quedarían a ±3 s de tu salida (la zona de aire limpio). En multiclase suma, con la mitad de peso, los más rápidos que te alcanzarán y los más lentos que tendrás que adelantar.
4. Repite el cálculo para cada vuelta de tu ventana de parada y recomienda la mejor.

**Qué ves:** `WAIT n LAPS` si conviene esperar, `BOX NEXT LAP` si la mejor opción es la actual, barras por vuelta (verde aire limpio, ámbar un coche, rojo dos o más), el coche más cercano a tu salida con su hueco, la pérdida de parada y los litros a repostar. También aparece como cinta de tráfico en el dashboard del Pitboard y como widget de OBS.

---

## OBS y retransmisión

iFuel sirve la aplicación en `http://127.0.0.1:7071` y cada widget tiene su propia página con **fondo transparente**, lista para una *Fuente de navegador* de OBS. La forma más fácil es el menú **«OBS: copiar URL de widget»**; también puedes escribirlas a mano:

| Widget | URL |
| --- | --- |
| Combustible | `http://127.0.0.1:7071/#/obs/fuel` |
| Standings | `http://127.0.0.1:7071/#/obs/standings` |
| Battle / relative | `http://127.0.0.1:7071/#/obs/relative` |
| Pit clear air | `http://127.0.0.1:7071/#/obs/pitclear` |
| Bandera amarilla | `http://127.0.0.1:7071/#/obs/yellow` |
| Piloto, meteo, coche, dashboard | `…/#/obs/driver`, `…/#/obs/weather`, `…/#/obs/car`, `…/#/obs/dash` |
| Tráfico rápido y pit helper | `…/#/obs/traffic`, `…/#/obs/pithelper` |

**Retransmisión completa** (1920×1080, fondo transparente):

```
http://127.0.0.1:7071/#/replay?design=ribbon&palette=f1&gap=interval&guides=1&phase=10&serie=Mi%20Liga
```

| Parámetro | Valores |
| --- | --- |
| `design` | `tv` · `ribbon` · `pylon` |
| `palette` | `cyan` · `f1` · `green` · `orange` · `mono` · `custom` |
| `gap` | `leader` (contra el líder) · `interval` (contra el de delante) |
| `guides` | `1` muestra marcos guía en los huecos reservados (p. ej. para el trazado del circuito) · `0` los oculta |
| `phase` | segundos por fase de la torre: `5` · `10` · `15` · `20` |
| `serie` | texto del título (nombre de tu liga o serie) |

---

## Análisis de vueltas (.ibt)

La pestaña **Análisis** del pitboard abre los archivos `.ibt` que iRacing guarda en tu carpeta de telemetría y analiza tu sesión:

- Detecta las vueltas por cruce de línea, descarta las no comparables (boxes, salidas de pista) y calcula tu **vuelta ideal**, media y desviación.
- Gráfica de **evolución de la sesión** y tabla de vueltas con diferencia contra tu mejor.
- Compara cualquier vuelta con tu mejor: velocidad, freno y acelerador sobre la distancia y **tiempo perdido acumulado por curva**.
- **Mapa del circuito** coloreado por velocidad, con cada curva marcada (resáltala desde la tabla).
- **Solo vuelta rápida:** limita el análisis a tu mejor vuelta.
- **Comparar con otro piloto:** carga el `.ibt` de otro piloto del mismo circuito y compáralo curva a curva.
- **Vuelta óptima:** suma tus mejores zonas y te dice, curva a curva, dónde ganar tiempo (frenar más tarde, presión de freno, velocidad mínima, aceleración antes) comparando con tu vuelta más rápida en cada zona.

<p align="center">
  <img src="docs/screenshots/pitboard-analysis.png" alt="Pitboard · Análisis de vueltas" width="80%">
</p>

El análisis corre en un proceso aparte para no afectar al overlay y tiene límites de tamaño y de tiempo.

---

## Spotter

Un asistente de voz integrado, con voces naturales pregrabadas en español (y la voz del sistema como respaldo). Cada aviso se activa o desactiva por separado, las frases se editan en `spotter-frases.json` (menú **Spotter → Editar frases**) y se silencia en boxes y en el replay.

| Categoría | Avisos |
| --- | --- |
| **Coches alrededor** | Izquierda, derecha, tres en línea, dos a un lado y libre. |
| **Banderas** | Bandera azul (con el número del coche que te dobla), amarilla con distancia, debris, coche parado y bandera a cuadros. |
| **Estrategia** | Combustible crítico, ventana de parada abierta, entrada a boxes y última vuelta. |
| **Meteo** | Riesgo de lluvia, empieza y deja de llover. |

---

## Privacidad y seguridad

- **Todo es local.** El servidor de telemetría escucha solo en `127.0.0.1:7071`; iFuel no envía datos de telemetría a ningún servicio ni pide cuentas. La única conexión externa es la comprobación opcional de versiones nuevas (consulta pública a `api.github.com`, sin enviar datos tuyos); se desactiva en *Avanzado → Comprobar actualizaciones automáticamente*. No descarga ni instala nada: solo avisa y abre la página del release.
- Solo la propia aplicación puede usar sus canales internos; las ventanas no pueden navegar a otras páginas ni abrir ventanas nuevas, y se deniegan todos los permisos del navegador (cámara, micrófono, USB…).
- El servidor valida la cabecera `Host` y envía cabeceras de seguridad.
- Electron se empaqueta con los *fuses* de seguridad activados (sin `RunAsNode`, sin `NODE_OPTIONS`, sin inspector y cargando solo desde `app.asar`).
- La lectura de `.ibt` tiene límites de tamaño y el análisis se ejecuta con tope de memoria y de tiempo.
- Las dependencias se revisan con `npm audit`.


---

## Informes de sesión

iFuel graba sola cada sesión y, al cerrar, guarda un `.zip` con la grabación y el log en `Documentos\iFuel-informes`. **Nunca se envía solo**: sirve para adjuntarlo cuando reportes un problema. No se abre ninguna carpeta por sorpresa. Antes de compartirlo, ten en cuenta que el log puede incluir rutas de tu equipo (por ejemplo, con tu nombre de usuario de Windows).

En el menú **Informes de sesión** puedes desactivar la grabación (se aplica al reiniciar), generar un informe ahora, abrir la carpeta o **borrar informes** (todos, conservar los 5 últimos o los de más de 30 días).

Las versiones beta (`-beta.N`) siguen grabando siempre y guardan en `Documentos\iFuel-beta`. El procedimiento para una prueba con iRacing está en [`docs/PRUEBA-REAL.md`](docs/PRUEBA-REAL.md) y las novedades de cada beta, en [`docs/PRUEBA-BETA.txt`](docs/PRUEBA-BETA.txt).


## Soporte y comunidad

- **Ayuda y dudas:** el canal de soporte del [Discord de Racing Day](https://discord.gg/eFJdPbFxGN) (comunidad en español). Si tienes un fallo, adjunta el `.zip` de [Informes de sesión](#informes-de-sesión).
- **Errores y mejoras:** abre un [issue en GitHub](https://github.com/empg80/iFuel/issues).
- **Vídeos, directos y novedades:** [web de Racing Day](https://racingday-simracing.netlify.app) y [YouTube](https://www.youtube.com/@RacingDaySimracing).
- **Otra herramienta del canal:** [iRacing Optimizer](https://github.com/empg80/iRacing-Optimizer), para analizar y ajustar el rendimiento gráfico de iRacing.


## Hoja de ruta

La hoja de ruta y las notas de cada versión están en [`docs/ROADMAP.md`](docs/ROADMAP.md). Las novedades se anuncian en el [Discord](https://discord.gg/eFJdPbFxGN).

---

## Créditos y licencia

- Diseño y pruebas: **Racing Day** ([web](https://racingday-simracing.netlify.app) · [YouTube](https://www.youtube.com/@RacingDaySimracing) · [Discord](https://discord.gg/eFJdPbFxGN)).
- Lectura de telemetría: [`irsdk-node`](https://github.com/bengsfort/irsdk-node). Tipografías: [Barlow](https://github.com/jpt/barlow) y Barlow Condensed (SIL Open Font License).
- iRacing es una marca de iRacing.com Motorsport Simulations. iFuel es un proyecto independiente y no está afiliado a iRacing.
- **Licencia:** [MIT](LICENSE). El nombre y el logo de Racing Day **no** están cubiertos por la licencia: no se pueden reutilizar sin permiso.
