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
| `package.json` | Le dice a Railway cómo arrancar (`npm start`) |

No usa librerías externas: solo Node 18 o superior.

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
- `/health` — estado del servidor

## Límites del prototipo

- El historial y la configuración se guardan en el navegador de quien la usa.
- El RUES abierto no trae cifras financieras: se escriben a mano.
- Las consultas se guardan en memoria 10 minutos y hay un límite de 60 por minuto por usuario.
