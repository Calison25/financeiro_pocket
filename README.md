# financeiro_pocket
App destinato a gestão financeira pessoal.

## Keep-alive do Supabase

O Supabase free pausa o projeto apos 7 dias sem atividade. O endpoint `GET /api/cron/keepalive`
faz um upsert real na tabela `keepalive` e e chamado diariamente (06:00 America/Sao_Paulo) por um
Vercel Schedule declarado em `vercel.json` (`schedules` > `supabase-keepalive`).

1. Aplique `supabase/migrations/019_create_keepalive.sql` no SQL Editor do Supabase antes do deploy.
2. Gere um segredo (`openssl rand -hex 32`) e configure `CRON_SECRET` em Vercel > Project > Settings >
   Environment Variables (Production e Preview); faca redeploy. A Vercel envia `Authorization: Bearer <CRON_SECRET>`.
3. Teste: `curl -H "Authorization: Bearer $CRON_SECRET" https://<app>/api/cron/keepalive` (sem o header, 401).
4. Confira: `SELECT * FROM keepalive;` (`last_ping` atualizado).
5. No painel de Schedules da Vercel, use "Run now" para disparar manualmente.

**Plano B**: se o build recusar `schedules`, substitua-o em `vercel.json` por
`"crons": [{ "path": "/api/cron/keepalive", "schedule": "0 9 * * *" }]` (09:00 UTC). Nunca use os dois juntos.
