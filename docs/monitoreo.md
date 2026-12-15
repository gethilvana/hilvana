# Monitoreo · Monitoring

Hilvana sabe cuándo algo falla sin mirar a nadie: no hay Sentry, Crashlytics ni analítica en la web (romperían la promesa de privacidad). Hay dos piezas.

## 1. ¿Está en línea? `/api/health` + un monitor externo

`GET https://pdf.jorgegrajales.dev/api/health` responde `200 {"ok":true}` cuando el Worker corre y su almacenamiento (el Durable Object del presupuesto) responde, y `503 {"ok":false}` si no. No necesita clave, no cuenta planes y no se registra como error.

Configúralo en un servicio de monitoreo (lo hace Jorge, con su cuenta):

1. **UptimeRobot** (plan gratis, cada 5 minutos): *Add New Monitor* → tipo **HTTP(s) – Keyword** → URL `https://pdf.jorgegrajales.dev/api/health` → palabra clave `"ok":true` → *Alert when keyword not exists*. Alerta por correo a jorge@jorgegrajales.dev.
2. Un segundo monitor **HTTP(s)** a `https://pdf.jorgegrajales.dev/` (la web estática, que no pasa por el Worker).
3. Opcional: una página de estado pública de UptimeRobot.

Cloudflare Health Checks hace lo mismo, pero exige un plan pago.

## 2. ¿Qué está fallando? Errores contados en el Worker

Cada respuesta 5xx de `/api/*` y cada excepción suma uno a `errors:<día>` en el Durable Object, bajo su código estable (`BUDGET`, `UNAVAILABLE`, `LICENSE_CHECK`, `FORGET`, `EXCEPTION`…). Nunca se guarda el pedido, un mensaje, la dirección ni nada que identifique a alguien; el contador rechaza cualquier cosa que no sea un código corto en mayúsculas. Los errores 4xx (pedidos mal formados, límites) no se cuentan: no son fallas del servicio.

Para verlos, con la clave de prueba (la misma de `AGENT_TEST_KEY`):

```bash
curl -s https://pdf.jorgegrajales.dev/api/stats -H "x-hilvana-test-key: $HILVANA_TEST_KEY" | jq '.days | with_entries(select(.value.errors))'
```

Da los últimos 31 días: planes gratis y pagados por día, lo que gastó la bolsa gratis ese día en USD (`spentFree`), y `errors` cuando hubo alguno.

## Qué revisar si suena una alerta

- `503` en `/api/health`: el Durable Object no responde. Revisa el estado de Cloudflare y los despliegues recientes del Worker.
- Muchos `BUDGET`: se agotó la bolsa del mes (D33). Es intencional; sube `BUDGET_USD` o `PAID_BUDGET_USD` si corresponde.
- Muchos `BUDGET_DAY`: la bolsa gratis gastó su parte del día. Vuelve sola al día siguiente (UTC). Si pasa varios días seguidos con `spentFree` alto, alguien está usando el asistente a toda velocidad; si es uso real, sube `BUDGET_USD`.
- `UNAVAILABLE` muchas veces en pocos minutos: puede ser el corte automático tras 5 fallas seguidas de Workers AI; se reabre solo al minuto.
- `UNAVAILABLE` o `EXCEPTION`: Workers AI o el contador fallan, o hay un error del Worker. Reprodúcelo con `npm test -w @hilvana/worker` y los registros de `wrangler tail` (la observabilidad está apagada a propósito; `tail` es en vivo y no guarda nada).
