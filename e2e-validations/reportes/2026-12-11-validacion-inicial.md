# Hilvana · Validación inicial de la suite independiente · 2026-12-11

- Base de producto: `fb6f5c0627ea420cf57387ab6e2f6ee14ea7560a`; candidato: cambios de automatización de este parche, sin cambios al producto. Build local Vite `index-D-ANkHDv.js`; no se usó producción.
- Linux, Node 24.24.0, Playwright 1.65.2, Chromium 158.0.8127.0 instalado como alternativa en el entorno local, Poppler y fixtures sintéticos.
- `npm ci`, `npm run build`, `npm run build:web`, comprobación TypeScript de los tres archivos .ts y `npm run e2e:validations`: completados. El comando completo usó `CHROME_PATH` para ese Chromium porque el CDN de Playwright no estuvo disponible en el entorno.
- Resultado final: **14 aprobadas de 14** en 18 s: nueve funcionales y cinco visuales; cero fallos u omisiones. La corrida visual aislada también pasó 5/5. Las primeras iteraciones de R02 detectaron dos problemas del propio test (selector ambiguo y expectativa de deshabilitar en vez de rechazar al ejecutar), no defectos nuevos del producto.
- EX-10: dos descargas sintéticas verificadas. El caso OCR conservó texto de control; el caso manual conservó una zona raster de control. En los dos se verificó que no hubiera objetos de imagen con huella idéntica al original de prueba. Esto no garantiza ausencia de todos los posibles remanentes para otros PDFs.
- Visual: layout, recortes, contraste del CTA, foco y diálogo de privacidad, con una captura por caso. No se aprobaron referencias píxel a píxel; la comparación está disponible de forma optativa.
- Fuera de alcance: exploración de 30 min, CI remoto, Safari físico, producción, modelo real y cobros/licencias. La configuración de CI ejecuta esta suite aparte de la matriz ya existente de navegador.

**Recomendación: listo para revisión humana del cambio de QA.** La aprobación de una publicación sigue dependiendo de la evidencia del candidato real y de la revisión humana.
