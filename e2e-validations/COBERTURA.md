# Cobertura y límites de la validación independiente

La auditoría del 9 de diciembre cruzó casos de usuario con la suite del producto. Esta carpeta automatiza el subconjunto prioritario que ganó una comprobación independiente sobre la salida o la presentación. La suite existente de `packages/web/e2e/` y las pruebas de motor siguen siendo parte del gate de CI.

| Caso de auditoría | Evidencia independiente en esta carpeta | Cobertura complementaria o límite |
|---|---|---|
| R01 / EX-10 · tachado | OCR → tachado: el texto seleccionado no aparece y se conserva un control. Área sobre escaneo: píxeles del archivo final cambian en el área y no en el control. En ambos casos se comprueba que no queden objetos de imagen con la huella exacta del original sintético. | Validación defensiva de recursos del PDF en la suite de motor; no afirmar confidencialidad universal. |
| R02 · dividir y cambiar rangos | Contenido exacto de ambos resultados, retiros de descarga anterior y rechazo de rango inválido. | `content.spec.ts` cubre varias partes y ZIP. |
| R03 · reordenar y preservar enlaces | El marcador de orden y el enlace interno señalan la página correcta del PDF descargado. | Los destinos eliminados y los marcadores requieren controles complementarios. |
| R04 · formularios | El PDF editable conserva el valor; el aplanado lo muestra y no deja campos. | `form.spec.ts` cubre selección, radios, alfabeto latino extendido y vaciado. |
| R05 · proteger y abrir PDF | No duplicado en la suite independiente. | Pruebas existentes de contraseña conocida y de motor; no implica compatibilidad con todos los productores. |
| R06 / EX-04 · firma | No duplicado en la suite independiente. | Pruebas de firma del producto y `pdfsig` en CI Linux; verificar el ciclo completo con certificado sintético si cambia. |
| R07 / EX-01 · unir PDF y Word | PDF–Word–PDF, texto y orden exactos, sin solicitudes de escritura. | `lifecycle.spec.ts` cubre inicio sin conexión y recuperación. |
| R08–R11 · sanear, comprimir y convertir | No duplicados. | Suites de contenido, limpieza y conversiones. Explorar casos de enlaces, fuentes e idiomas que cambien. |
| R12 · KDP | Fuente declarada con y sin uso, estado correcto y dimensiones de salida. | No es una aceptación del archivo por Amazon. |
| R13 · «Pídelo en palabras» | Plan de dos pasos simulado: alias, ejecución explícita, orden y numeración descargada. | El navegador no llama a un modelo real. El smoke público y cobros/licencias en sandbox se informan por separado. |
| R14 · PDF a Excel, filas idénticas | Dos tablas sintéticas en la misma página, cada una con una fila real idéntica: ambas deben existir en el XLSX y el total debe ser 250 en los dos modos de hojas. | El caso «Todo en una hoja» detecta la pérdida de una fila que se confunde con encabezado. |
| R15 · PDF a Excel, decimales | Comprueba el tipo y valor en el XLSX de cifras inequívocas y ambiguas. Si hay selector, exige que el punto explícito se respete; sin selector, exige conservar el texto ambiguo. | No es una garantía de extracción universal. Los casos de Excel tienen aserciones estrictas, sin fallos esperados. |
| R16 · PDF a Excel sin tablas | Con «Incluir el texto fuera de las tablas» apagado, exige un aviso comprensible si no se detecta ninguna tabla. | El libro vacío es válido técnicamente, pero no es una extracción exitosa. |
| R17 · PDF a Excel, filas de texto | Dos tablas independientes con títulos distintos en páginas consecutivas empiezan con la misma fila de datos de texto. El XLSX debe conservar ambas. | Una fila solo de texto no basta para inferir que es encabezado. |
| VIS-01–04 / EX-02 · presentación | Cinco casos: escritorio claro/oscuro, móvil estrecho, diálogo bajo y navegación por teclado. | Capturas y reglas de layout por defecto. Píxeles optativos con referencias aprobadas. Safari físico y compartir/guardar/reabrir quedan manuales. |

Para EX-03 (páginas legales offline), consulta `lifecycle.spec.ts`. Los bordes de AES R6, resolución efectiva, idiomas/enlaces de Word y fuentes de formularios (EX-05–09) siguen en sus suites de producto o en exploración dirigida: no se declaran aprobados por este subconjunto.
