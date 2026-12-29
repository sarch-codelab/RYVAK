# Seguridad

## Cómo reportar una vulnerabilidad

No abras un issue público con datos de una vulnerabilidad. Escribe al equipo por el canal privado de
seguridad del repositorio de GitHub (pestaña **Security → Report a vulnerability**) o a los mantenedores del
proyecto.

Incluye, si puedes:

- Qué ocurre y qué impacto tiene.
- Pasos para reproducirlo.
- Versión, navegador y si usas el backend de Supabase.

Respondemos lo antes posible y te avisamos cuando haya un arreglo publicado.

## Qué esperamos que hagas

- No accedas a datos de otras personas ni los modifiques.
- No hagas pruebas de carga contra la demo pública.
- Da un tiempo razonable para publicar el arreglo antes de hacerlo público.

## Qué hacemos nosotros

- Los tokens de bots se guardan solo como hash SHA-256 y nunca se pueden leer desde el navegador.
- Todas las tablas de Supabase tienen Row Level Security; el cliente usa solo la llave `anon`/`publishable`.
- Las llaves de servicio (`SUPABASE_SERVICE_ROLE_KEY`), si existen, viven solo en el servidor (SFU, push) y
  nunca en el frontend.
- Los webhooks se firman con HMAC-SHA256 (`X-RYVAK-Signature`).
