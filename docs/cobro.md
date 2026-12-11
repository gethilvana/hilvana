# Cobro del asistente · Charging for the assistant

Decisión tomada con el documento de monetización v1.0 (3 de diciembre de 2026): **el asistente se abre con el cobro listo**. Todo lo que corre en el equipo sigue gratis, sin límite y sin cuenta.

## Qué se vende

**Piloto solo mensual (decisión de Jorge, 11 de diciembre de 2026):** mientras dura el piloto se vende solo Hilvana Pro mensual. El plan anual y el paquete de 200 planes salen de la web, de los textos legales y de `.env.production`; Jorge los archiva en Polar. El Worker sigue sabiendo validar claves de paquete (`limit_usage`), por si vuelven más adelante con un vencimiento de unos 12 meses.

| Producto | Precio | Qué da | Cómo lo cuenta Hilvana |
|---|---|---|---|
| Cupo gratis | USD 0 | 20 planes al mes por navegador | Guía en el navegador (`localStorage`); el candado real es el tope de gasto gratis (D20) |
| Hilvana Pro mensual | USD 5 al mes | Hasta 500 planes al mes (uso justo), mientras la suscripción esté activa | El Worker cuenta planes por mes con la huella de la clave |
| Apoyar a Hilvana | Libre | Nada a cambio | Un enlace a GitHub Sponsors (Polar no permite donaciones) |

Un **plan** es cada llamada a `/api/plan` que trae una respuesta que la página puede leer: una receta, una pregunta o un «no se puede». Una pregunta de vuelta es otro plan. Si el motor rechaza una receta y el asistente la corrige solo, esa corrección no es otro plan: el Worker solo la perdona una vez, y solo si es la receta que acaba de contar para esa clave. Sin licencia, la guía del navegador cuenta igual (una vez por intercambio, en la primera respuesta legible).

**Lo que no es un plan:** si el modelo falla, se vence (20 s con gpt-oss-120b y luego 15 s con gpt-oss-20b, por debajo de los 45 s que espera el navegador) o responde algo vacío o que no es JSON, no se descuenta nada, ni de la licencia ni de la guía del navegador. El costo de esa llamada sí se suma a la bolsa de gasto, porque Cloudflare la cobra igual, pero no se cuenta como plan en `/api/stats`. Una respuesta ilegible igual llega a la página, que pregunta otra vez con lo que estaba mal; si esa segunda respuesta se puede leer, ahí sí cuenta, porque la primera no fue un plan. La corrección de una receta que sí se pudo leer no cuenta otra vez.

## Cómo funciona, sin cuentas

1. La persona compra en Polar y recibe una **clave de licencia** por correo.
2. La pega en «¿Tienes una licencia?» del asistente. El navegador la comprueba con `POST /api/license` (no gasta planes) y la guarda en `localStorage` (`hilvana.license`).
3. Cada plan lleva la clave en la cabecera `x-hilvana-license`. Nunca va en el cuerpo, así que nunca llega al modelo.
4. El Worker la valida con el endpoint público de Polar (`/v1/customer-portal/license-keys/validate`, sin token):
   - **Pro** (sin `limit_usage`): se pregunta a Polar como mucho una vez por hora. Si Polar no responde, la clave sigue sirviendo una semana. El conteo mensual vive en el Durable Object, con la huella SHA-256 de la clave. Borrar los datos del navegador quita la comprobación en caché y deja el conteo, así que la misma clave no vuelve a empezar el mes. El plan se aparta antes de llamar al modelo (así dos pestañas no toman a la vez el último del mes) y se devuelve si no hay respuesta legible (`/unuse`), solo dentro del mismo mes. La corrección automática de una receta rechazada no aparta un plan.
   - **Paquete** (con `limit_usage`): antes de llamar al modelo se pregunta a Polar si le queda algún plan, sin gastarlo. Después de una respuesta legible se pide `increment_usage: 1`, porque Polar no permite devolver un plan. Polar responde 400 al pasarse: si otra pestaña gastó el último plan mientras tanto, esa respuesta no se entrega (`402 LICENSE_EMPTY`), así que dos pestañas nunca gastan más de lo comprado. El costo de esa llamada queda en la bolsa, pero no cuenta como plan entregado en `/api/stats`.
5. Respuestas: `402 LICENSE_INVALID` (clave desconocida, vencida o revocada), `402 LICENSE_EMPTY` (paquete agotado), `429 FAIR_USE` (Pro pasó los 500 del mes) `503 LICENSE_CHECK` (no se pudo comprobar) y `503 UNAVAILABLE` (el modelo no respondió; no se descontó nada).

Lo que guarda Hilvana de una licencia: la huella, el tipo, la última comprobación y los planes del mes. Nunca la clave, el nombre ni el correo (Polar sí los tiene: es el comerciante).

## Dos bolsas de gasto

| Bolsa | Variable | Por defecto | Qué pasa al llegar |
|---|---|---|---|
| Gratis | `BUDGET_USD` | 10 | Se pausa el asistente gratis; quien tiene licencia sigue. Además, cada día gasta como máximo lo que queda del mes repartido entre los días que faltan (`BUDGET_DAY`, se renueva al día siguiente) |
| Pagada | `PAID_BUDGET_USD` | 10 | Se pausa también para licencias |

En las dos, el enrutador pasa a gpt-oss-20b al 80 % (`SWITCH_AT`, D21), y cada llamada reserva su peor caso antes de ir al modelo (docs/agente-integrado.md, sección 4).

**Regla del tope (monetización, sección 7):** cada mes, `PAID_BUDGET_USD` = ingreso neto del mes anterior en Polar, con un mínimo de 10. Así el asistente pagado nunca cuesta más de lo que produce.

## Medir sin rastrear

El Durable Object cuenta **planes por día**, separados en gratis y pagados, sin nada más. Para verlos:

```bash
curl -H "x-hilvana-test-key: $AGENT_TEST_KEY" https://pdf.jorgegrajales.dev/api/stats
```

## Puesta en marcha (lo hace Jorge)

1. **Polar** (primero en el sandbox, `sandbox.polar.sh`):
   - Crear la organización y copiar su **ID** (es público).
   - Un beneficio *License Keys* «Hilvana Pro» **sin** límite de uso, y dos productos que lo comparten: «Hilvana Pro anual» (USD 36 cada año) y «Hilvana Pro mensual» (USD 5 cada mes). Polar no permite precio mensual y anual en el mismo producto.
   - Un beneficio *License Keys* «200 planes» con **límite de uso = 200** y sin vencimiento, y el producto «200 planes de Hilvana», pago único de USD 10, con ese beneficio.
   - Un enlace de pago (*Checkout link*) para cada uno.
   - **Donaciones:** Polar las rechaza (su política de uso aceptable solo admite productos digitales). Van por GitHub Sponsors, disponible en Colombia y sin comisión desde cuentas personales.
2. **Cloudflare**, en `wrangler.jsonc` o en el panel del Worker:
   - `POLAR_ORG_ID` = el ID de la organización.
   - `POLAR_API` = `https://sandbox-api.polar.sh` para probar; `https://api.polar.sh` en producción.
   - `PAID_BUDGET_USD` según la regla del tope.
3. **Build de la web:** los enlaces están en `packages/web/.env.production` (`VITE_BUY_PRO_MONTHLY` y `VITE_DONATE`, que apunta al perfil de GitHub Sponsors). Un enlace vacío no se muestra. Las variables del entorno de build de Cloudflare, si existen, tienen prioridad. Desde el 11 de diciembre de 2026 la web ya no lee `VITE_BUY_PRO` (anual) ni `VITE_BUY_PACK` (paquete), aunque sigan puestas en Cloudflare.
   - `VITE_AGENT=true` el día que el asistente se abra para todos.
4. **Prueba de punta a punta en el sandbox:** comprar con la tarjeta de prueba `4242 4242 4242 4242` (en el sandbox, los correos solo llegan a miembros de la organización: compra con tu propio correo), pegar la clave, pedir un plan y revisar `/api/stats`.
5. **Producción (hecho el 7 de diciembre de 2026):** organización `f6a50d7c-0458-4f31-b803-dcfc4fdf2c0f`, `POLAR_API` = `https://api.polar.sh` y los enlaces reales en `.env.production`. `PAID_BUDGET_USD` = 10 el primer mes.
6. **Abrir (hecho el 7 de diciembre de 2026):** `AGENT_ENABLED = "true"` en `wrangler.jsonc` y `VITE_AGENT=true` en `packages/web/.env.production`. Para cerrarlo otra vez, volver a `"test"` y quitar `VITE_AGENT` (el modo de prueba sigue funcionando con la clave).
7. Antes de abrir (hecho el 7 de diciembre de 2026: el contador indicó abrir y revisar según los montos; el empleador quedó informado según el código de conducta): consultar con un contador (persona natural con RUT, ingresos del exterior vía Polar) y revisar la política del empleador sobre proyectos personales con ingresos (monetización, sección 7.1).

Los precios del texto de la web están en `packages/web/src/i18n.ts` (`priceLine`, `license.buyPro`) y en `PRICING.md` (las páginas `/precios/` y `/en/pricing/`). Si cambian en Polar, cambian en los dos sitios, y también los enlaces de `packages/web/.env.production`. La política de reembolsos está en `REFUND.md` (`/reembolsos/` y `/en/refund/`).

## Lo que falta en el panel de Polar

El 11 de diciembre de 2026 los tres enlaces de producción abrían el checkout y decían que la organización está en modo de prueba: los pagos reales no están disponibles hasta que Jorge termine la revisión de la cuenta (Finance → Account). Los tres productos existen, con beneficio de clave de licencia, y los tres tienen la descripción vacía. Con el piloto solo mensual, se queda a la venta solo «Hilvana Pro Month».

Polar pide, para esa revisión, una descripción de lo que se vende (al menos 30 caracteres: qué es, para quién y cómo se cobra), un sitio público, un correo de soporte verificado, la identidad del dueño y una cuenta para recibir el dinero. Hilvana es software de PDF con un asistente que cuenta planes. No es un redactor de inteligencia artificial de propósito general, ni una donación.

### Textos para pegar en cada producto

El checkout de Polar está en inglés. Conviene pegar el texto en inglés en la descripción del producto. El español queda aquí por si hace falta.

**Qué vende la organización** (el campo de la revisión, no el de cada producto):

> Hilvana is PDF software. The tools run on the customer's device and are free. Hilvana Pro, a monthly subscription (USD 5 a month), sells a metered planning assistant called Ask in words. The assistant receives a short instruction and file details such as page count and size. It does not receive the document's contents. Buyers get a license key by email. This is not a general AI writer and not a donation.

> Hilvana es software de PDF. Las herramientas corren en el equipo de quien lo usa y son gratis. Hilvana Pro, una suscripción mensual (USD 5 al mes), vende un asistente de planificación que cuenta los planes, «Pídelo en palabras». El asistente recibe una instrucción corta y datos del archivo, como el número de páginas y el tamaño. No recibe el contenido del documento. Quien compra recibe una clave de licencia por correo. No es un redactor de inteligencia artificial de propósito general, ni una donación.

**Hilvana Pro Month** (USD 5 al mes):

> Monthly license for Hilvana Pro. Hilvana is PDF software that runs on your device; those tools stay free. Pro is a metered planning assistant (Ask in words): up to 500 plans a month while this subscription is active. A plan is each request to the assistant. A follow-up question counts as another plan. If the assistant fixes a plan that did not fit your files on its own, that correction does not count. It does not receive the document's contents, only a short instruction and file details such as page count and size. You receive a license key by email and paste it into the assistant. The service starts as soon as you pay. The subscription renews each month until you cancel. You can cancel any time; cancellation takes effect on the next billing date. This is not a general AI writing tool and not a donation. USD 5 per month.

> Licencia mensual de Hilvana Pro. Hilvana es software de PDF que corre en tu equipo; esas herramientas siguen gratis. Pro es un asistente de planificación que cuenta los planes («Pídelo en palabras»): hasta 500 planes al mes mientras la suscripción esté activa. Un plan es cada consulta al asistente. Una pregunta de vuelta cuenta como otro plan. Si el asistente corrige solo un plan que no encajaba con tus archivos, esa corrección no cuenta. No recibe el contenido del documento, solo una instrucción corta y datos del archivo, como páginas y tamaño. Recibes una clave por correo y la pegas en el asistente. El servicio empieza apenas pagas. La suscripción se renueva cada mes hasta que la cancelas. Puedes cancelar cuando quieras; la cancelación vale en la siguiente fecha de cobro. No es una herramienta de escritura de propósito general, ni una donación. USD 5 al mes.

### Lista para Jorge

1. En Polar, archiva los productos «Hilvana Pro Year» y «200 Plans» (o quítales el enlace de pago) para que solo quede a la venta «Hilvana Pro Month». La web ya no los muestra.
2. Abre Finance → Account de la organización `hilvana` y termina la revisión: sitio `https://pdf.jorgegrajales.dev`, correo de soporte verificado, identidad y cuenta para recibir el dinero. Luego envía la revisión.
3. Pega el texto en inglés de arriba en la descripción de «Hilvana Pro Month», y el de la organización en el campo «qué vendes» de la revisión.
4. Confirma que «Hilvana Pro» no tiene límite de uso en Polar (Hilvana cuenta los 500 al mes).
5. En «Hilvana Pro Month», agrega un campo de checkout tipo casilla, obligatorio, que enlace los términos y avise que el servicio empieza al pagar. Texto sugerido para la etiqueta: `I agree to the [Terms of use](https://pdf.jorgegrajales.dev/en/terms/) and the [refund policy](https://pdf.jorgegrajales.dev/en/refund/). I understand that the service starts as soon as I pay, which limits the right of withdrawal where it applies.` La versión en español de las páginas es `https://pdf.jorgegrajales.dev/terminos/` y `https://pdf.jorgegrajales.dev/reembolsos/`. En español: `Acepto los [Términos de uso](https://pdf.jorgegrajales.dev/terminos/) y la [política de reembolsos](https://pdf.jorgegrajales.dev/reembolsos/). Entiendo que el servicio empieza apenas pago, lo que limita el derecho de retracto cuando proceda.`
6. ✅ El asistente ya no descuenta planes cuando el modelo falla (el «PR2» del plan del 9 de diciembre; ver «Lo que no es un plan» arriba).
7. Cuando Polar permita cobrar, compra una clave real, pégala en el asistente, pide un plan, reembolsa ese pedido en el panel y comprueba que la clave deja de servir.
