# Cobro del asistente · Charging for the assistant

Decisión tomada con el documento de monetización v1.0 (3 de diciembre de 2026): **el asistente se abre con el cobro listo**. Todo lo que corre en el equipo sigue gratis, sin límite y sin cuenta.

## Qué se vende

| Producto | Precio | Qué da | Cómo lo cuenta Hilvana |
|---|---|---|---|
| Cupo gratis | USD 0 | 20 planes al mes por navegador | Guía en el navegador (`localStorage`); el candado real es el tope de gasto gratis (D20) |
| Hilvana Pro anual | USD 36 al año | Hasta 500 planes al mes (uso justo) y lo alojado que venga | El Worker cuenta planes por mes con la huella de la clave |
| Hilvana Pro mensual | USD 5 al mes | Igual | Igual |
| Paquete de planes | USD 10 | 200 planes, sin vencimiento | Polar lleva el saldo (`limit_usage`); cada plan suma uno |
| Apoyar a Hilvana | Libre | Nada a cambio | Un enlace a GitHub Sponsors (Polar no permite donaciones) |

Un **plan** es cada llamada a `/api/plan`. Con licencia cuentan también las preguntas de vuelta y el reintento automático. Sin licencia, el reintento no gasta la guía del navegador.

## Cómo funciona, sin cuentas

1. La persona compra en Polar y recibe una **clave de licencia** por correo.
2. La pega en «¿Tienes una licencia?» del asistente. El navegador la comprueba con `POST /api/license` (no gasta planes) y la guarda en `localStorage` (`hilvana.license`).
3. Cada plan lleva la clave en la cabecera `x-hilvana-license`. Nunca va en el cuerpo, así que nunca llega al modelo.
4. El Worker la valida con el endpoint público de Polar (`/v1/customer-portal/license-keys/validate`, sin token):
   - **Pro** (sin `limit_usage`): se pregunta a Polar como mucho una vez por hora. Si Polar no responde, la clave sigue sirviendo una semana. El conteo mensual vive en el Durable Object, con la huella SHA-256 de la clave.
   - **Paquete** (con `limit_usage`): cada plan pide `increment_usage: 1` antes de llamar al modelo. Polar responde 400 al pasarse, así que dos pestañas nunca gastan más de lo comprado.
5. Respuestas: `402 LICENSE_INVALID` (clave desconocida, vencida o revocada), `402 LICENSE_EMPTY` (paquete agotado), `429 FAIR_USE` (Pro pasó los 500 del mes) y `503 LICENSE_CHECK` (no se pudo comprobar).

Lo que guarda Hilvana de una licencia: la huella, el tipo, la última comprobación y los planes del mes. Nunca la clave, el nombre ni el correo (Polar sí los tiene: es el comerciante).

## Dos bolsas de gasto

| Bolsa | Variable | Por defecto | Qué pasa al llegar |
|---|---|---|---|
| Gratis | `BUDGET_USD` | 10 | Se pausa el asistente gratis; quien tiene licencia sigue |
| Pagada | `PAID_BUDGET_USD` | 20 | Se pausa también para licencias |

En las dos, el enrutador pasa a gpt-oss-20b al 80 % (`SWITCH_AT`, D21).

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
3. **Build de la web:** los enlaces están en `packages/web/.env.production` (`VITE_BUY_PRO`, `VITE_BUY_PRO_MONTHLY`, `VITE_BUY_PACK` y `VITE_DONATE`, que apunta al perfil de GitHub Sponsors). Un enlace vacío no se muestra. Las variables del entorno de build de Cloudflare, si existen, tienen prioridad.
   - `VITE_AGENT=true` el día que el asistente se abra para todos.
4. **Prueba de punta a punta en el sandbox:** comprar con la tarjeta de prueba `4242 4242 4242 4242` (en el sandbox, los correos solo llegan a miembros de la organización: compra con tu propio correo), pegar la clave, pedir un plan y revisar `/api/stats`.
5. **Producción (hecho el 7 de diciembre de 2026):** organización `f6a50d7c-0458-4f31-b803-dcfc4fdf2c0f`, `POLAR_API` = `https://api.polar.sh` y los enlaces reales en `.env.production`. `PAID_BUDGET_USD` = 10 el primer mes.
6. **Abrir (hecho el 7 de diciembre de 2026):** `AGENT_ENABLED = "true"` en `wrangler.jsonc` y `VITE_AGENT=true` en `packages/web/.env.production`. Para cerrarlo otra vez, volver a `"test"` y quitar `VITE_AGENT` (el modo de prueba sigue funcionando con la clave).
7. Antes de abrir (hecho el 7 de diciembre de 2026: el contador indicó abrir y revisar según los montos; el empleador quedó informado según el código de conducta): consultar con un contador (persona natural con RUT, ingresos del exterior vía Polar) y revisar la política del empleador sobre proyectos personales con ingresos (monetización, sección 7.1).

Los precios del texto de la web están en `packages/web/src/i18n.ts` (`license.buyPro`, `buyPack`…). Si cambian en Polar, cambian ahí también.
