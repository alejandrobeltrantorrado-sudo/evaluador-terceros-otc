# Evaluador de terceros OTC

Prototipo para evaluar cuentas de terceros antes de habilitar retiros OTC en Buda.

- Consulta real al RUES (datos.gov.co, dataset `c82u-588k` de Confecámaras) desde el servidor.
- Resultado de listas (Compliance Tracker) **simulado** hasta conectar su API.
- Reglas de prevención de LA/FT configurables en la pestaña "Configuración de reglas".

## Archivos

| Archivo | Para qué |
|---|---|
| `server.js` | Sirve la página y consulta el RUES en `/api/rues` |
| `public/index.html` | La aplicación |
| `siis.js` | Lee los reportes masivos de la Supersociedades que estén en el repositorio |
| `package.json` | Le dice a Railway cómo arrancar (`npm start`) e instala `exceljs` para leer Excel |

Requiere Node 18 o superior. La única librería es `exceljs`, para leer los Excel de la Supersociedades.

## Variables de entorno en Railway

| Variable | Obligatoria | Qué hace |
|---|---|---|
| `ACCESS_USER` y `ACCESS_PASS` | Recomendada | Pide usuario y clave para entrar. Sin ellas, cualquiera con el enlace puede usarla |
| `SOCRATA_APP_TOKEN` | Opcional | Token gratuito de datos.gov.co; evita límites de consultas |

Railway define `PORT` por su cuenta.

## Rutas

- `/` — la aplicación
- `/api/rues?nit=900123456` — búsqueda por NIT (si se escribe con dígito de verificación, reintenta sin él)
- `/api/rues?q=texto` — búsqueda por razón social
- `/api/siis?nit=900123456` — cifras financieras de la Supersociedades: primero consulta el SIIS en línea y, si falla, usa los Excel cargados
- `/health` — estado del servidor, con el número de empresas cargadas de la Supersociedades

## Límites del prototipo

- El historial y la configuración se guardan en el navegador de quien la usa.
- El RUES abierto no trae cifras financieras: se escriben a mano.
- Las consultas se guardan en memoria 10 minutos y hay un límite de 60 por minuto por usuario.

## Supersociedades en línea

El servidor consulta el mismo servicio que usa la página pública del SIIS (`siis_backend/.../siis_financieros/_search`). No es una API documentada: si la Supersociedades la cambia o la bloquea, el evaluador sigue funcionando con los Excel cargados y con cifras escritas a mano. La URL se puede cambiar con la variable `SIIS_URL`.

## Reportes de la Supersociedades (respaldo)

El servidor lee al arrancar todos los `.xlsx` que estén en la raíz o en la carpeta `supersociedades`, y reconoce por sus encabezados:

- Estado de situación financiera (formulario 210030): total de activos, total pasivos, patrimonio total.
- Estado de resultado integral (formulario 310030): ingresos de actividades ordinarias y ganancia.
- Carátula (formulario 10000): unidad de diligenciamiento (miles de pesos), para convertir a pesos.

Por cada NIT usa el corte más reciente y, si hay varios puntos de entrada, prefiere el individual sobre el separado y el consolidado. Los ingresos de cortes que no son a 31 de diciembre no se usan en las reglas, porque son parciales del año.

Para actualizar: descarga del SIIS los mismos formularios del nuevo año y súbelos al repositorio. Si dos archivos se llaman igual (por ejemplo, de puntos de entrada distintos), cámbiales el nombre antes de subirlos.
