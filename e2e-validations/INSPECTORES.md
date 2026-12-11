# Inspectores independientes de Hilvana

Tu trabajo es entregar evidencia para que una persona decida si se publica. No valides tu propia implementación ni fusiones cambios. Si el implementador abrió el PR, el inspector trabaja desde otro checkout y verifica el comportamiento, no solo las conclusiones del PR.

## 1. Corre la validación determinística

Desde la raíz, con Node 22+, npm y Poppler (`pdftoppm` disponible en el PATH):

```sh
npm ci
npm exec --workspace @hilvana/web -- playwright install chromium
npm run build
npm run build:web
npm run e2e:validations
# Solo la batería visual:
npm run e2e:validations:visual
```

- Fija el SHA candidato y el último SHA aceptado. Si necesitas compararlos, usa dos checkouts. Registra Node, sistema, Chromium, idioma y dimensiones. Usa el lockfile, contextos limpios y datos sintéticos. El build de producción se sirve en localhost:4187; no es una comprobación del despliegue público. `CHROME_PATH` permite un Chromium compatible instalado, pero no califica una referencia visual de otra plataforma.
- Conserva el resultado original antes de diagnosticar. Un test intermitente, omitido o bloqueado no cuenta como aprobado. En los flujos con salida, examina el PDF descargado, no solo «Listo». No añadas cuentas, llaves, documentos reales ni pagos al gate.
- La suite independiente complementa `npm run e2e -w @hilvana/web`; no sustituye esa matriz. Consulta [la cobertura](COBERTURA.md) antes de afirmar que un flujo está validado. Un plan simulado no confirma un proveedor real ni la facturación.

## 2. Valida la presentación

Las pruebas visuales por defecto verifican geometría, contraste del CTA, foco, desbordes y diálogo de privacidad. Adjuntan PNG al informe HTML. Incluyen escritorio claro/oscuro, un móvil estrecho y un viewport bajo; no representan Safari en un iPhone físico.

Para comparar por píxeles, fija sistema, fuentes y versión de Playwright/Chromium. Genera las referencias **desde un SHA base aceptado**, no desde el candidato que quieres evaluar:

```sh
HILVANA_VISUAL_BASELINES=1 npm run e2e:validations:visual -- --update-snapshots=all
# Una vez revisadas esas referencias, vuelve a ejecutar sin --update-snapshots:
HILVANA_VISUAL_BASELINES=1 npm run e2e:validations:visual
```

Conserva las referencias aprobadas en `__screenshots__/` y compara allí el candidato sin regenerarlas. No hay referencias de píxeles aprobadas incluidas inicialmente. Para cada diferencia material, adjunta esperada, real y diff; indica quién se afecta y si el cambio es intencional. No regeneres en bloque ni amplíes tolerancias para silenciar fallos. Si cambia el diseño con aprobación, actualiza solo los PNG afectados.

## 3. Explora aparte (30 minutos)

Elige un riesgo cambiado o no cubierto; anota objetivo, comienzo y fin reales. Prueba combinaciones, cancelación, recuperación y límites relevantes. En el sitio público, usa documentos sintéticos y flujos ordinarios; no compres, no actives licencias y no hagas cambios persistentes. No uses pruebas ofensivas. Si no completaste los 30 minutos, registra el tiempo efectivo y lo que quedó pendiente. No repitas la batería y la cuentes como exploración.

## 4. Reporta, actualiza y entrega a revisión humana

Usa [la plantilla](reportes/PLANTILLA.md) para entregar un informe consolidado. El artefacto local `artifacts/` contiene HTML, JSON, capturas y trazas de fallos. En Git versiona los casos, fixtures sintéticos, el resumen sin datos sensibles y referencias visuales aceptadas, no trazas masivas.

Al agregar una regresión referencia su hallazgo y confirma que las aserciones detectan una desviación funcional controlada y pasan con el arreglo. Si no puedes estabilizarla, deja el caso como exploratorio y explica por qué. Vuelve a correr la batería completa. No edites código de producto para hacer pasar una prueba en la misma inspección.

Cierra con **listo para revisión humana**, **no listo**, o **evidencia insuficiente**. Un defecto crítico abierto o no comprobado impide recomendar publicación. El revisor humano decide; el CI no publica ni hace merge.
