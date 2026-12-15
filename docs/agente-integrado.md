# Agente integrado en la web · Diseño

Estado: **aprobado**, 28 de noviembre de 2026 (propuesta del 26). Implementa la decisión D9b del PRD (sección 9.4) con los resultados de [agent-benchmark.md](agent-benchmark.md). Las decisiones D19 a D22 están al final.

*Integrated web agent: design proposal. The person describes a task in words; a model turns it into a recipe from names, kinds and page counts only; the recipe is shown and runs in the browser.*

## 1. Qué hace

La persona carga sus archivos en la web, escribe lo que quiere ("une estos tres, quita la página 2 y ponle número a las páginas") y recibe un **plan**: los pasos en lenguaje simple, con los destructivos marcados. Al confirmar, el plan corre en el navegador, igual que cualquier herramienta de hoy. Si el plan no le sirve, la persona puede abrirlo en la herramienta de recetas y ajustarlo a mano.

El agente **planea, no ejecuta**. El documento nunca sale del equipo: el modelo solo recibe el pedido y, por cada archivo, un alias en vez de su nombre (salvo que la persona lo desactive), tipo, número de páginas, tamaño y si es escaneado o está protegido.

## 2. Flujo

```mermaid
sequenceDiagram
  participant N as Navegador (pdf.jorgegrajales.dev)
  participant W as Worker de Hilvana (mismo dominio)
  participant P as Presupuesto (Durable Object)
  participant AI as Workers AI
  N->>N: Lee nombre, tipo, páginas y tamaño de cada archivo
  N->>W: POST /api/plan {pedido, archivos, idioma, versión del prompt}
  W->>W: Límite por IP, tamaño del pedido
  W->>P: ¿Qué modelo toca este mes?
  P-->>W: 120b · 20b · pausa
  W->>AI: prompt v2 + pedido
  AI-->>W: {recipe | question | unsupported}
  W->>P: Suma el costo de la llamada
  W-->>N: La respuesta, sin cambios
  N->>N: plan() local sobre los archivos reales
  alt receta inválida
    N->>W: Un reintento con los errores del motor
  end
  N->>N: Muestra el plan · confirma destructivos · pide contraseña en el equipo
  N->>N: Corre la receta en el Web Worker
```

1. **El navegador arma la consulta** con lo que ya sabe de cada archivo. Es el mismo formato que usa el arnés (`userMessage` en `bench/agent/prompt.mjs`).
2. **El Worker de Hilvana** recibe la consulta en `/api/plan`, en el mismo dominio. La política de seguridad de la web (`connect-src 'self'`) no cambia, y no se agrega ningún script de terceros.
3. **El Worker elige el modelo** según el gasto del mes (sección 4), llama a Workers AI por el binding `AI`, sin token, y devuelve la respuesta tal cual. No guarda el pedido ni la respuesta, y no los escribe en registros.
4. **El navegador valida** la respuesta con `plan()` sobre los archivos reales. Si el motor la rechaza, hace **un** reintento, enviando solo los mensajes de error del motor, que no traen contenido de los documentos. Si vuelve a fallar, ofrece las herramientas manuales.
5. **Según la respuesta:**
   - **Receta:** el navegador muestra el plan. Los pasos destructivos piden confirmación, como hoy. Si la respuesta trae `passwordOnDevice`, el campo de contraseña aparece en la página y la contraseña nunca sale del equipo.
   - **Pregunta:** se muestra y la persona responde. La segunda consulta lleva el pedido, la pregunta y la respuesta; no hay historial más largo.
   - **No soportado:** se muestra el motivo y la herramienta manual más cercana, si existe.

## 3. Qué viaja y qué no

| Viaja al Worker y al modelo | No viaja nunca |
|---|---|
| El pedido escrito (máximo 500 caracteres) | Bytes de ningún archivo |
| Por archivo: nombre, tipo, páginas, tamaño en KB, `scanned`, `protected` | Texto, imágenes o metadatos internos de las páginas |
| Idioma y versión del prompt | Contraseñas (las de entrada y las del resultado se escriben en el equipo) |
| En el reintento: los mensajes de error de `plan()` | Identificadores de persona, cookies, analítica |

Los **nombres de archivo** pueden traer datos personales ("extracto Juan Pérez.pdf"). Por eso viajan como alias por defecto (`file-1.pdf`, `file-2.docx`, que conservan solo la extensión), y así lo dice la página de privacidad (D19, cambiada el 11 de diciembre de 2026). El modelo planea sobre los alias; la página los cambia por los nombres reales antes de que el motor revise la receta, y cambia los nombres reales por los alias en los mensajes del motor que vuelven al modelo en el reintento. Pedidos como "en orden cronológico" o "primero el anexo" pueden salir peor: para ellos la persona puede apagar el interruptor «Ocultar los nombres de archivo» y enviar los nombres reales. El interruptor no se recuerda: cada vez que se abre la página vuelve a estar activado. Lo que la persona escriba en el pedido o en su respuesta viaja tal cual.

En el **Worker**, la observabilidad queda apagada, como hoy (`observability.enabled: false`). El código no registra cuerpos de petición, y el presupuesto solo guarda totales del mes (sección 4).

En **Workers AI**, Cloudflare no retiene el contenido ni entrena con él (PRD, sección 9.4). La página de privacidad debe decir esto, nombrar los modelos y enlazar la política de Cloudflare antes de activar el agente.

## 4. Enrutador y tope de gasto

| Gasto del mes (uso, sin los USD 5 de Workers Paid) | Modelo | Por qué |
|---|---|---|
| Menos del 80 % del tope | gpt-oss-120b | 96,4 % de acierto, p95 de 9 s |
| Del 80 % al 100 % | gpt-oss-20b | 94,4 % de acierto a 56 % del costo |
| Tope alcanzado | Ninguno: el agente se pausa hasta el mes siguiente | Las herramientas manuales siguen funcionando |

- **El presupuesto** vive en un Durable Object con un contador por mes. Cada respuesta de Workers AI trae los tokens usados; el Worker los convierte a dólares con los precios de `models.json` y los suma. El tope inicial es USD 10 (D9b). Cloudflare no ofrece un tope duro de gasto para Workers AI, solo alertas, así que este contador es la única protección real.
- **Tope diario de la bolsa gratis (acumulable; decisión de Jorge, 11 de diciembre de 2026).** Cada día UTC puede gastar lo que quedaba del tope mensual al empezar el día, repartido entre los días que faltan, hoy incluido. Con USD 10 el 1.º de diciembre son unos USD 0,32 (unos 200 planes con 120b); un día que gasta menos deja más para los siguientes, y el último día puede gastar todo lo que queda. Así, un script que gaste a toda velocidad solo cierra el asistente gratis hasta el día siguiente, no hasta fin de mes. Al llegar, `/api/plan` responde `503 BUDGET_DAY` y la web dice que vuelva mañana. La bolsa pagada no tiene tope diario: un cliente nunca se queda sin asistente por lo que gasten otros.
- **Reserva antes de llamar.** Antes de cada llamada, el Worker reserva en el Durable Object el peor caso: toda la conversación como entrada (unos 3 caracteres por token, más de lo real) y los 4.000 tokens de salida permitidos, unos USD 0,005 con 120b. Si la reserva no cabe en el tope del mes o en el del día, no llama al modelo. Al volver la respuesta, se cobra lo real y se devuelve la diferencia, en el mes y el día de la reserva. Así, muchas llamadas a la vez no pueden pasar el tope entre todas.
- **Llamadas vencidas.** Una llamada que pasa su tiempo de espera sigue corriendo en Workers AI y se cobra, así que su reserva se queda completa. Una que falla de inmediato se devuelve.
- **Corte automático.** Si Workers AI falla 5 llamadas seguidas (vencidas o con error), el Worker deja de llamarlo por 60 segundos y responde `503 UNAVAILABLE`. Pasado ese minuto, una falla más lo vuelve a cortar; una respuesta, buena o no, reinicia la cuenta.
- **Si el contador falla**, el Worker no llama al modelo. Ante la duda, se pausa; nunca gasta sin poder contar.
- **Tiempo de espera:** 20 s con 120b; si se vence, un intento de 15 s con 20b (los dos juntos quedan por debajo de los 45 s que espera el navegador). Groq (escenario B) se activa solo si Workers AI falla en la práctica, con retención cero (D22). No está conectado.
- **Capacidad con el tope de USD 10:** unos 8.300 planes al mes con 120b, sumando la capa gratis de unos 68 planes diarios. Supuesto: unos 3.800 tokens de entrada y 350 de salida por plan, como midió el arnés.

## 5. Cuota por persona sin rastrear a nadie

El PRD fijaba 30 planes gratis al mes por persona (sección 12). La web, desde que el asistente está abierto (7 de diciembre de 2026), muestra 20. No hay cuentas, y D13 dice que no se envía nada que identifique a nadie. Hay tres mecanismos posibles:

| Mecanismo | Qué protege | Costo para la privacidad |
|---|---|---|
| **Tope global** (sección 4) | El bolsillo de Hilvana, sin importar quién gaste | Ninguno |
| **Límite por IP** (Rate Limiting de Cloudflare: 5 planes por minuto; el binding solo admite ventanas de 10 o 60 segundos) | Un abuso concentrado desde una conexión | Cloudflare ve la IP en cualquier caso; no se guarda nada |
| **Contador en el navegador** (20 al mes, en el almacenamiento local) | Muestra a cada persona su cupo | Ninguno; es fácil de saltar, pero el tope global sigue mandando |

Decisión (D20): usar las tres. El cupo de 20 es una guía honesta, no un candado; el candado real es el tope global. Una alternativa más fuerte sería Turnstile, el reto anti-bots de Cloudflare, pero exige cargar un script de terceros y rompe la política de seguridad de la web. Queda descartada mientras exista otra opción.

## 6. Un solo contrato para el arnés y el producto

El prompt, el esquema filtrado y el lector de respuestas pasan de `bench/agent/prompt.mjs` y `grade.mjs` a `@hilvana/recipes`, como un módulo `planner`: `systemPrompt`, `userMessage`, `plannerSchema`, `parseAnswer`, `PROMPT_VERSION`. Tanto el Worker como el arnés importan de ahí, así que lo que se mide es exactamente lo que corre.

Reglas:

- **Ningún cambio al prompt sin arnés:** cambiar `PROMPT_VERSION` obliga a correr el corpus principal y los reservados con el modelo principal. Se publica solo si ambos quedan en 90 % o más, y sin bajar más de 2 puntos frente a la versión anterior (PRD, sección 10.3).
- **La versión del prompt viaja en cada consulta.** El Worker rechaza versiones que no conoce, para que una pestaña vieja no use un contrato distinto.

## 7. Plan de construcción

1. ✅ **Contrato en el paquete:** mover el planificador a `@hilvana/recipes`, con sus pruebas. El arnés pasa a importarlo de ahí. No cambia ningún resultado.
2. ✅ **Worker `/api/plan`** (`packages/worker`, sección 10): script del Worker junto a los archivos estáticos, binding `AI`, Durable Object del presupuesto, límite por IP y tamaño máximo del pedido. Pruebas con un Workers AI simulado. Ojo: hoy el Worker solo sirve archivos (`wrangler.jsonc`) y esto le agrega código de servidor por primera vez.
3. ✅ **Interfaz** (0.24.0): la herramienta «Pídelo en palabras», en Automatizar (`packages/web/src/agent.ts` y `agent-panel.tsx`).
   - Una caja con el pedido, de máximo 500 caracteres, y tres ideas en cada idioma, más el interruptor «Ocultar los nombres de archivo», activado por defecto (D19).
   - El plan legible con `plan().steps`. Los pasos destructivos van marcados y piden confirmación antes de ejecutar.
   - «Guardar como receta» la deja en Mis recetas, para ajustarla y repetirla.
   - La pregunta del modelo con su respuesta. El caso «no soportado». Los errores del Worker: apagado, límite por IP, tope del mes, versión vieja, sin conexión.
   - El cupo de 20 planes al mes por navegador (D20). Una pregunta de vuelta gasta uno. La corrección automática, cuando el motor rechaza la receta, no.
   - `passwordOnDevice` muestra los campos de contraseña en la página. La contraseña entra en la receta solo al ejecutar, y la receta que se ve o se guarda no la lleva.
   - Cada receta se revisa con `plan()` contra los archivos reales en el Web Worker. Si el motor la rechaza, se hace **un** reintento con sus mensajes en inglés.
   - El código del agente, con el esquema de recetas que trae, se carga solo al abrir la herramienta: 34 KB comprimidos aparte del bundle principal.
4. ✅ **Pruebas de extremo a extremo** (`packages/web/e2e/agent.spec.ts`, con `/api/plan` simulado):
   - Qué viaja: solo `request`, `inputs` y `promptVersion`, y de cada archivo solo nombre, tipo, páginas y tamaño. Ningún trozo de 32 bytes de los documentos aparece en el cuerpo, y la contraseña nunca viaja.
   - Confirmación de pasos destructivos, pregunta y respuesta, reintento único, alias de nombres, contraseña en el equipo, errores, y guardar como receta.
   - La revisión de accesibilidad (axe) del panel.
   - La guarda de red de todas las pruebas ahora admite `/api/plan`, y nada más.
5. ✅ **Privacidad:** `PRIVACY.md` y el diálogo «Cómo comprobarlo» de la web, este último solo cuando el agente está visible.
6. ✅ **Abierto para todos desde el 7 de diciembre de 2026.** `AGENT_ENABLED` es `"true"` y el build de la web trae `VITE_AGENT=true`. Para cerrarlo otra vez, volver a `"test"` y quitar `VITE_AGENT`. El modo de prueba sigue funcionando con la clave (sección 10, paso 3).

**Supuesto por medir.** El arnés midió una sola vuelta (pedido → respuesta). La segunda vuelta, tras una pregunta o un rechazo del motor, usa el historial que el Worker ya admite:
- el turno `assistant` lleva la respuesta anterior del modelo en JSON compacto;
- el turno `user` lleva la respuesta de la persona o la lista de problemas del motor.

Conviene sumar al arnés casos de dos vueltas antes de cambiar `PROMPT_VERSION`.

## 8. Decisiones (28 de noviembre de 2026)

| # | Decisión | Opciones consideradas | Decidido |
|---|---|---|---|
| D19 | Nombres de archivo | Enviar los nombres reales · enviar alias (`file-1.pdf`) y perder pedidos como "en orden cronológico" · nombres reales con un interruptor "ocultar nombres" · alias por defecto con un interruptor para enviar los nombres reales | Alias por defecto, con el interruptor "ocultar nombres" activado, que la persona puede apagar, y dicho en la página de privacidad (cambiada el 11 dic 2026; antes: nombres reales por defecto) |
| D20 | Cuota por persona | Las tres capas de la sección 5 · agregar Turnstile (script de terceros) · cuentas | Las tres capas, sin Turnstile |
| D21 | Umbral del enrutador | Pasar a 20b al 80 % del tope · solo 120b, pausa al tope · solo 20b | 80 % |
| D22 | Groq como respaldo | Activarlo desde el inicio, con retención cero · después, si Workers AI falla en la práctica | Después: un proveedor menos al lanzar |

## 9. Supuestos y riesgos

- **El corpus es sintético.** El 96,4 % mide si el modelo entiende el contrato, no cómo pide la gente real. Sin guardar pedidos (D13), la única forma de aprender de ellos es que la persona comparta una receta por voluntad propia, o que reporte un plan equivocado con un botón que muestre exactamente qué se enviará.
- **Instrucciones escondidas en nombres de archivo:** en el arnés, gpt-oss-20b obedeció un nombre de archivo malicioso en 2 de 3 corridas. Como el plan siempre se muestra y los secretos nunca viajan, el daño posible es un paso de más visible, no una acción a escondidas.
- **Precios y políticas cambian.** Se revisan cada trimestre, y los precios de `models.json` deben coincidir con los que usa el contador del presupuesto.

## 10. El Worker en producción

`packages/worker` y `wrangler.jsonc`. Solo `/api/*` ejecuta código; el resto lo sirve Cloudflare como archivos estáticos.

| Variable | Valor inicial | Qué hace |
|---|---|---|
| `AGENT_ENABLED` | `"false"` | `"true"` activa el agente. `"test"` solo responde a peticiones con la cabecera `x-hilvana-test-key` igual al secreto `AGENT_TEST_KEY`. Cualquier otro valor responde 404 |
| `BUDGET_USD` | `"10"` | Tope de gasto mensual en modelos (D9b) |
| `SWITCH_AT` | `"0.8"` | Fracción del tope en la que se pasa a gpt-oss-20b (D21) |

**Respuestas.** `200 {answer, model, promptVersion}`, donde `answer` es el texto del modelo y el navegador lo lee con `readAnswer()`. Los errores son:

| Código | Error | Cuándo |
|---|---|---|
| 404 | `NOT_FOUND` | Agente apagado |
| 403 | `ORIGIN` | La petición no viene de la misma web |
| 400 | `BAD_*` | Cuerpo mal formado |
| 413 | `TOO_LARGE` | Cuerpo de más de 32 KB |
| 409 | `PROMPT_VERSION` | Pestaña vieja: hay que recargar |
| 429 | `RATE_LIMITED` | Límite por IP |
| 503 | `BUDGET` | Tope del mes alcanzado |
| 503 | `BUDGET_DAY` | Bolsa gratis: se gastó la parte de hoy; vuelve al día siguiente (UTC) |
| 503 | `UNAVAILABLE` | Falló el modelo o el contador, o el corte automático está activo |

**Activación paso a paso:**

1. **Desplegar.** Mezclar en main despliega con el agente apagado. El primer despliegue crea el Durable Object `Budget`.
2. **Activar el modo de prueba.** Crear el secreto `npx wrangler secret put AGENT_TEST_KEY` y poner `AGENT_ENABLED` en `"test"` desde el panel o en `wrangler.jsonc`.
3. **Probar en vivo.**
   - **Desde la terminal:** `HILVANA_TEST_KEY=… node scripts/agent-smoke.mjs https://pdf.jorgegrajales.dev` envía cinco casos del corpus y los califica con el arnés. Esto confirma de paso la forma de la respuesta del binding de Workers AI, que su documentación no publica.
   - **Desde la web:** en la consola del navegador (F12), en pdf.jorgegrajales.dev, ejecutar `localStorage.setItem('hilvana.agentKey', '<la misma clave>')` y recargar. «Pídelo en palabras» aparece solo en ese navegador, y sus pedidos llevan la cabecera de prueba. Para quitarla: `localStorage.removeItem('hilvana.agentKey')`.
4. **Encender para todos**, cuando la prueba en vivo esté bien:
   - poner `AGENT_ENABLED` en `"true"` en `wrangler.jsonc`;
   - definir `VITE_AGENT=true` como variable del build en Workers Builds, o en el script `build:web`, para que la herramienta aparezca para todos.

   Ojo: `wrangler deploy` reemplaza las variables del panel con las de `wrangler.jsonc`. Cambia `AGENT_ENABLED` en el archivo, no solo en el panel, o el siguiente despliegue lo vuelve a apagar.

**Supuestos y límites conocidos:**

- **Vistas previas.** Cloudflare no genera URLs de vista previa para Workers con Durable Objects, así que las ramas no tienen una vista previa con el agente. Por eso existe el modo `"test"` en producción.
- **Llamadas vencidas.** Si gpt-oss-120b supera los 20 s, se intenta una vez con 20b, que tiene 15 s; si tampoco responde, no se descuenta ningún plan. La reserva del peor caso se queda, porque la llamada vencida sigue corriendo en Workers AI y se cobra.
- **Costo conservador.** El contador no resta los Neurons gratis del día: cuenta de más, nunca de menos.
