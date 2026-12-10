# Alertas de CRM por Telegram

El CRM envía avisos al chat privado vinculado por cada usuario. En Configuración, el usuario puede elegir su cuenta propia de Instagram, los recordatorios de sus llamadas y las tareas de prioridad alta que le corresponden. Puede pausar las alertas o desvincular el bot desde la misma pantalla.

- **Instagram.** DM reciente y sin contestar de la cuenta seleccionada. Requiere la etiqueta de agenda o de lead calificado, o una revisión vigente del asistente de Chats que indique responder y detecte interés comercial o de agenda. Sale como máximo un aviso por conversación cada dos horas.
- **Llamadas.** Recordatorio de una llamada propia agendada o confirmada que empieza dentro de los próximos 30 minutos. Si se reprograma, el nuevo horario puede generar otro aviso.
- **Tareas.** Prioridad alta, pendiente o en curso, con vencimiento hoy (hora de Argentina). Va a los responsables asignados o al dueño si quedó sin asignar. La alerta indica si corresponde a un cliente o proyecto.

Los avisos llevan un botón hacia el registro en el CRM. El contenido del DM, los borradores y las notas internas se consultan en el CRM. La vista previa usa ejemplos ficticios.

## Habilitar en un entorno

1. Aplicá la migración `20261208022000_crm_telegram_alerts.sql`.
2. Creá el bot en BotFather. En el entorno del servidor, configurá `ALTAB_TELEGRAM_BOT_TOKEN`, `ALTAB_TELEGRAM_BOT_USERNAME` sin `@`, un `ALTAB_TELEGRAM_WEBHOOK_SECRET` distinto de `CRON_SECRET`, y `NEXT_PUBLIC_APP_URL` con la URL pública HTTPS. Usá `ALTAB_TELEGRAM_MODE=off` mientras preparás la conexión. [BotFather](https://core.telegram.org/bots/features#botfather)
3. Registrá el webhook de Telegram con el método `setWebhook`. Pasá la URL `https://<dominio>/api/telegram/webhook`, el valor de `ALTAB_TELEGRAM_WEBHOOK_SECRET` en `secret_token` y `["message"]` en `allowed_updates`. Verificá el destino con `getWebhookInfo`. [Telegram Bot API](https://core.telegram.org/bots/api#setwebhook)
4. Programá un `GET` a `/api/jobs/telegram-alerts` cada cinco minutos con `Authorization: Bearer <CRON_SECRET>`. El cron nativo de Vercel Hobby admite ejecuciones diarias. Para cinco minutos usá un scheduler HTTPS o el cron de un plan Vercel que admita esa frecuencia. [Límites de cron de Vercel](https://vercel.com/docs/cron-jobs/usage-and-pricing)
5. Cambiá a `ALTAB_TELEGRAM_MODE=live`. En Configuración, vinculá tu chat de Telegram por el enlace temporal, actualizá el estado y activá las categorías que quieras recibir.

El registro de entregas evita repetir un evento confirmado en el CRM. Ante un límite `429`, el despacho se reanuda según `retry_after`. Los errores transitorios se reintentan hasta cinco veces mientras el evento siga vigente. Si Telegram acepta el mensaje pero su confirmación se pierde, un reintento puede generar una segunda entrega. [Parámetros de respuesta de Telegram](https://core.telegram.org/bots/api#responseparameters)

## Verificación sin envíos

- Con `ALTAB_TELEGRAM_MODE=preview`, llamá al cron con el bearer del entorno. La respuesta tiene `status: "simulated"`, `sent: 0` y tres ejemplos sintéticos.
- Ejecutá `node --experimental-strip-types --test tests/crm-telegram-alerts.test.mjs` para probar el formato, la vinculación y un transporte simulado.
- Corré `tests/crm-telegram-alerts-assertions.sql` sobre una base local migrada. Crea datos dentro de una transacción para verificar alcance, elegibilidad, deduplicación, pausa y reintentos.
