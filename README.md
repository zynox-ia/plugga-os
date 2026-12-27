# plugga-os

Sistema operacional interno da **Plugga / Waze Energia**, organizado como um
monorepo pnpm + Turborepo com Next.js, NestJS e contratos TypeScript
compartilhados.

> **Limite operacional:** o sistema **está em produção** em
> <https://os.plugga.app.br> — autenticação, estudos de eficiência energética e
> e-mail transacional (Resend) rodam com dado real. O que continua **fora** do
> escopo é escrita, envio, configuração ou cutover em Bitrix, OMIE,
> PluggaMob/OCPP, PagBank, WhatsApp, Telegram, OpenClaw e crons de terceiros.
>
> Comandos do dia a dia e publicação: **[ops/GUIA.md](ops/GUIA.md)**.
> Regras para contribuir: **[AGENTS.md](AGENTS.md)**.

## Estrutura

| Caminho | Responsabilidade |
|---|---|
| `apps/web` | Aplicação Next.js |
| `apps/api` | API NestJS em monólito modular |
| `packages/shared` | DTOs, tipos, enums e eventos livres de framework |
| `packages/config` | Configuração compartilhada de tooling |
| `ops` | Publicação, backup e o guia de operação |

Aplicações podem importar pacotes; pacotes nunca importam aplicações. Web e API
se comunicam apenas por HTTP e pelos contratos de `packages/shared`.

## Pré-requisitos

- Node.js LTS na versão indicada por `.nvmrc`;
- Corepack habilitado (a versão de pnpm é fixada no `package.json`);
- Docker com Docker Compose para Postgres, Redis e armazenamento locais.

## Executar localmente

```bash
cp .env.example .env
corepack enable
corepack install
pnpm install --frozen-lockfile
docker compose up -d
pnpm db:generate
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Os nomes exatos dos scripts de banco são mantidos no `package.json`. O Compose e
as migrações destinam-se somente ao banco local definido em `.env`.

No Windows, a instalação e as verificações (`build`, `test`, `typecheck`) reutilizam
o Prisma Client quando o schema, a versão e os arquivos gerados estão atualizados.
Isso evita substituir a DLL enquanto a API local a utiliza. Mudanças no schema ou
na versão continuam exigindo geração, como orienta a
[documentação do Prisma](https://www.prisma.io/docs/orm/v6/prisma-client/setup-and-configuration/generating-prisma-client).
Se a geração necessária falhar por DLL em uso, pare somente a API deste projeto,
execute `pnpm db:generate` e reinicie-a. O comando explícito continua forçando a geração.

O empacotamento `standalone` do Next.js precisa criar links simbólicos. Se o
Windows negar essa permissão, valide o pacote Linux no Docker local, sem subir
serviços nem publicar a imagem:

```bash
docker build --target build -f apps/web/Dockerfile -t plugga-web:verificacao .
```

Com a API em execução, verifique:

```bash
curl --fail http://localhost:3001/health
```

### Tudo em Docker (`--profile app`)

O `compose.yaml` também sabe subir `api` e `web` como containers, para rodar o
sistema inteiro sem Node instalado:

```bash
cp .env.example .env
docker compose --profile app up -d --build
# web:  http://localhost:3000
# api:  http://localhost:3001/health
```

Os dois modos convivem de propósito:

| Comando | Sobe | Para quê |
|---|---|---|
| `docker compose up -d` | postgres, redis, rustfs | infra para `pnpm dev` |
| `docker compose --profile app up -d` | infra + api + web | sistema completo em containers |

Sem o profile nada mudou, então `pnpm dev` continua livre nas portas 3000/3001.
Para rodar os dois ao mesmo tempo, mude as portas publicadas dos containers:
`API_PORT=3101 WEB_PORT=3100 docker compose --profile app up -d`.

Diferenças deliberadas do container em relação ao `pnpm dev`:

- **`HOST=0.0.0.0`** — dentro do container o bind deixa de ser a proteção; quem
  protege é a rede do Compose e a porta publicada presa a `127.0.0.1`
  (ADR-0012). O container **não** fica exposto na rede local.
- **`DEV_AUTH_ENABLED=false`, fixo** — o container roda o caminho de auth real.
  O stub de header `x-dev-*` é conveniência do `pnpm dev` e é rejeitado aqui.
- **`web` fala com a API por `http://api:3001`**, pela rede interna. Essa URL não
  é alcançável do browser, e não precisa ser: o browser só fala com o `web`.
- **Migrações e seed** não rodam sozinhas. Aplique-os deliberadamente dentro
  do container: `docker compose exec api pnpm db:migrate:deploy` e
  `docker compose exec api pnpm db:seed`. Para o primeiro bootstrap, defina
  `SEED_ADMIN_EMAIL` e uma senha forte em `.env`; após o seed, retire
  `SEED_ADMIN_PASSWORD` do arquivo e recrie somente a API
  (`docker compose up -d --force-recreate api`). Assim um re-seed futuro não
  troca a senha administrativa silenciosamente.
- **O seed é só para ambiente local e CI. Nunca o rode em produção.** Na
  produção (a VPS) só se aplicam migrações (`migrate deploy`, pelo
  `ops/deploy.sh`); o seed não faz parte do deploy. As categorias e contas correntes "(exemplo)" do
  Financeiro só nascem com `SEED_SAMPLE_FINANCEIRO=true`, e os fornecedores, obras e
  cliente com UC "(exemplo)", com `SEED_SAMPLE_CADASTROS=true` (CI e a sua máquina);
  em produção a equipe cadastra os dela (a gerência do Financeiro, em Configurações).

> **Rate limit por IP fica mais grosso neste modo.** Com `api` e `web` em
> containers separados, a requisição chega à API pelo IP da bridge do Compose,
> não por loopback. Como o `web` não repassa `X-Forwarded-For` por padrão
> (`WEB_TRUST_PROXY=false`), a API vê todo mundo com o mesmo IP e o teto de
> `/auth/*` vira um balde compartilhado. É a escolha segura: o contrário —
> confiar num header que o cliente controla — permitiria burlar teto e lockout
> rotacionando o valor. O bloqueio por e-mail continua valendo normalmente.
> Só ligue `WEB_TRUST_PROXY=true` junto com `TRUST_PROXY` (ex.: `1`) quando
> houver de fato um proxy reverso reescrevendo o header.

### `pnpm db:seed` é bootstrap, não reset

O seed **semeia na criação e nunca reafirma** em linha existente. Reexecutar
atualiza apenas metadado de catálogo (`name`, `owner` de integração; nome de
exibição de usuário) e **preserva toda decisão de acesso e de cutover**:

| O que sobrevive a um reseed | Por quê |
|---|---|
| `integrations.mode` | decisão de cutover por domínio (ADR-0005/0009) — reverter fecharia o gate do migrador em silêncio |
| `integrations.status` / `last_sync_at` / `last_error` | estado operacional |
| `users.status` | controle de revogação de acesso (ADR-0008) — reverter reativaria conta desativada |
| papéis (`user_roles`) | revogação de privilégio — reconceder restauraria `admin` em silêncio |

Em banco novo o comportamento é o mesmo de sempre: usuários nascem `active`,
recebem seus papéis e as integrações nascem em `mock`.

Como o seed não desfaz mais nada, **resetar o ambiente local é um ato
explícito** — derrube o volume e recomece:

```bash
docker compose down -v      # apaga postgres_data, redis_data e rustfs_data (as faturas enviadas)
docker compose up -d
pnpm db:migrate:deploy
pnpm db:seed
```

A única exceção deliberada é a senha do admin — veja o aviso sobre
`SEED_ADMIN_PASSWORD` abaixo.

### Login real (self-hosted)

A autenticação padrão é **real e self-hosted** (ADR-0008): login por e-mail+senha,
sessão server-side opaca em Postgres, cookie `httpOnly`. O `seed` cria um admin
local a partir de `SEED_ADMIN_EMAIL`/`SEED_ADMIN_PASSWORD` do seu `.env`.

> **Deixe `SEED_ADMIN_PASSWORD` vazia depois do bootstrap inicial.** Enquanto ela
> estiver setada, cada `pnpm db:seed` reescreve o hash de senha do admin com esse
> valor — ou seja, desfaz uma troca de senha feita pela aplicação. O seed já não
> reativa usuário desativado nem devolve modo de integração revertido, mas a senha
> continua sendo reaplicada de propósito, para permitir recuperar acesso local.

```bash
cp .env.example .env
docker compose up -d
pnpm db:migrate:deploy
pnpm db:seed
pnpm --filter @plugga/api start   # ou: pnpm dev

# Login real (guarda o cookie de sessão em cookies.txt):
curl -i -c cookies.txt -X POST http://localhost:3001/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"admin@plugga.local","password":"local_only_change_me"}'

# Sessão atual usando o cookie:
curl --fail -b cookies.txt http://localhost:3001/auth/me

# Logout (revoga a sessão imediatamente):
curl -i -b cookies.txt -X POST http://localhost:3001/auth/logout
```

Administradores gerenciam usuários por `/auth/invite`, `/auth/users`,
`/auth/users/:id/roles` e `/auth/users/:id/deactivate`. Convite e reset emitem
tokens de uso único entregues por `EmailPort` (ADR-0010).

### Autenticação em duas etapas opcional

Cada pessoa pode ativar o autenticador em **Configurações → Perfil & Segurança**.
A ativação exige um código válido e fornece códigos de recuperação exibidos uma
única vez. O QR é gerado no próprio navegador; o segredo não vai a um serviço
externo. Depois de ativada, a proteção vale para senha e Google, com os mesmos
prazos de sessão de sete dias ou doze horas. Redefinir a senha preserva o 2FA.

A API precisa de `MFA_ENCRYPTION_KEY`: 32 bytes aleatórios em base64, independentes
de `AUTH_SESSION_SECRET`. Gere a chave no ambiente onde ela será guardada e
configure-a somente na API. Faça backup seguro junto dos procedimentos de
recuperação: trocar ou perder essa chave impede decifrar os autenticadores
existentes. Rotacionar a assinatura dos cookies não altera essa chave.

Sem chave configurada, o login das contas sem 2FA continua funcionando e a API
recusa novas ativações. Contas com 2FA ativo continuam exigindo o fator; uma
falha de configuração não desliga a proteção. A publicação exige as migrações
aditivas de MFA antes de iniciar a API atualizada.

Um Desenvolvedor pode remover o 2FA de outra pessoa mediante solicitação,
confirmando seu próprio segundo fator nos últimos cinco minutos. A ação é
auditada e encerra todas as sessões da conta afetada. A própria pessoa pode
desativar sua proteção após confirmação recente; não há obrigação por papel.

Sem outro Desenvolvedor habilitado, o operador autorizado pelo André pode usar
o procedimento emergencial abaixo, no ambiente e no banco explicitamente
aprovados. A autorização é operacional; a frase do comando não substitui essa
aprovação. O comando usa o pool de autenticação, registra a remoção em auditoria
e revoga todas as sessões e desafios da pessoa. Não há entrada alternativa no
login nem código permanente de dispensa do fator.

```bash
pnpm --filter @plugga/api mfa:emergency-remove --user UUID_DA_PESSOA --reason "Motivo autorizado da recuperação" --authorization AUTORIZADO_PELO_ANDRE
```

O ensaio local de permissões e concorrência usa o PostgreSQL isolado em 55433:
`pnpm --filter @plugga/api test:mfa`. Na CI, ele usa o serviço de testes do job.
O [ADR de 2FA](docs/adr/0001-autenticacao-em-duas-etapas-opcional.md) registra as
decisões e a recuperação operacional da última conta protegida.

### E-mail transacional (Resend ou Brevo)

O servidor escolhe o provedor. Com `EMAIL_PROVIDER=resend`, a chave e o
remetente do ambiente têm prioridade. Com `brevo` ou `noop`, a API tenta
primeiro o Resend do cofre, depois o Brevo do cofre e por fim o ambiente.
Se uma credencial do cofre estiver ilegível, a API registra o erro e tenta a
próxima opção. Se o provedor recusar o envio, a API não tenta outro.

| `EMAIL_PROVIDER` | Quando o adaptador é selecionado |
|---|---|
| `noop` (default) | Registra sem token ou link e não envia. O cofre ainda tem prioridade. |
| `brevo` | API Brevo na **conta do cliente** (staging/prod); exige `BREVO_API_KEY` |
| `resend` | API Resend na **conta do cliente** (staging/prod); exige `RESEND_API_KEY` |

Local recomendado: cofre de e-mail vazio e `EMAIL_PROVIDER=noop` (já no `.env.example`). O adaptador
Mailpit foi removido em 10/08/2026.
Credenciais reais no cofre podem disparar e-mails mesmo com `noop`.

Para trocar a chave no servidor, defina `EMAIL_PROVIDER=resend`, atualize
`RESEND_API_KEY`, `EMAIL_FROM_NAME` e `EMAIL_FROM_ADDRESS` e recrie o contêiner
da API. Guarde a chave apenas no ambiente secreto do servidor. No Resend, uma chave "Sending
access" basta. Templates de convite/reset são versionados no OS (não no editor de
templates do provedor).

Checklist de entregabilidade no DNS do cliente (não é código do OS; ADR-0010):

- [ ] SPF do provedor no domínio remetente (no Resend, os registros que o painel indica)
- [ ] DKIM do provedor publicado no DNS
- [ ] DMARC presente (ao menos `p=none` para monitorar)
- [ ] Remetente/domínio autenticado (verificado) no painel do provedor do cliente
- [ ] E-mail de teste com `spf=pass` / `dkim=pass` no cabeçalho

### Cutover auth (staging/prod)

Antes de expor a API fora de localhost:

- Defina `AUTH_ALLOWED_ORIGINS` com as origins do browser (ex.: `https://os.cliente.com`).
  Sem isso, o `OriginCheckGuard` só aceita localhost.
- Não force `AUTH_COOKIE_SECURE=false` em staging/prod — o cookie Secure deve
  permanecer ligado atrás de HTTPS.
- O processo web (`apps/web`) precisa ficar atrás de um reverse proxy que
  **sobrescreva** `X-Forwarded-For` com o IP real do cliente (nunca repasse um
  valor vindo do próprio cliente). A API só confia no hop loopback
  (`trust proxy: "loopback"` em `apps/api/src/main.ts`, já que ela escuta em
  `127.0.0.1`) para aplicar rate limiting por IP em `/auth/*` — sem um reverse
  proxy correto na frente do web, todo tráfego cai no mesmo balde.

### Escape hatch de desenvolvimento

`DEV_AUTH_ENABLED=true` habilita, **apenas em local/e2e**, um caminho por headers
`x-dev-principal`/`x-dev-roles`, coexistindo com o login real. Fica `false` por
padrão e é proibido em produção; nunca é o caminho de autenticação exposto.

A API escuta apenas em `127.0.0.1` por padrão. Para permitir acesso por outras
interfaces de rede em um ambiente local controlado, configure `HOST=0.0.0.0`
explicitamente.

Para encerrar apenas a infraestrutura local:

```bash
docker compose down
```

### Jobs assíncronos (BullMQ + Redis)

Jobs novos do OS rodam em uma fila **BullMQ** sobre o **Redis** do Compose
(ADR-0007/0011). O primeiro consumidor é o import read_only do Bitrix (abaixo).
Crons legados continuam apenas como **inventário read-only** (nada é criado,
pausado ou migrado).

| Variável | Efeito |
|---|---|
| `JOBS_ENABLED` | `false` por default: a API sobe sem Redis e a fila fica desabilitada (enqueue falha explicitamente, nunca descarta job em silêncio). `true` liga a fila + worker neste processo. |
| `REDIS_URL` | Redis local (guard de host local, como `DATABASE_URL`). |
| `AUTH_DATABASE_URL` | Pool obrigatório de autenticação/equipe, login restrito distinto do runtime no mesmo banco. |
| `JOBS_DATABASE_URL` | Pool distinto de jobs/espelho, obrigatório quando `JOBS_ENABLED=true`. |
| `JOBS_WORKER_CONCURRENCY` | Jobs processados em paralelo pelo worker (default `1`). |

Cada execução alimenta `job_runs` (`running → success/failed`, com
`attempt`, `duration_ms`, `error`, `triggered_by`) — observabilidade por
ADR-0007. Nenhum token/segredo entra em log.

As permissões dos três pools e o provisionamento antes de publicar estão em
[RLS de permissões](ops/rls-permissoes.md). Migrations usam o migrador separado;
a API recusa iniciar como dono das tabelas, superuser ou BYPASSRLS. Não publique
esta mudança antes de provisionar os logins e conferir os vínculos existentes.

Smoke da fila ponta a ponta (enqueue → worker → `job_runs`), com Redis + Postgres
do Compose; também roda na CI:

```bash
JOBS_ENABLED=true pnpm --filter @plugga/api test:jobs
```

### Bitrix Migrator (read_only, temporário)

O Bitrix Migrator lê **um** domínio prioritário — OPM, código `C7` — e espelha
os registros no Postgres do OS (ADR-0009). Ele é **read-only por construção**:
o adapter só aceita métodos de leitura (`.list`/`.get`/`.fields`) e recusa
qualquer método de escrita **antes** de emitir a requisição. Não existe caminho
de write para o Bitrix em nenhum estado de configuração.

| Variável | Efeito |
|---|---|
| `BITRIX_WEBHOOK_URL` | Webhook REST de entrada (token no path). **Segredo**: só em `.env`/secret — nunca no git, nunca na tabela `integrations`, nunca em log. Exigido `https` e path com `/rest/`. |
| `BITRIX_OPM_ENTITY_TYPE_ID` | `entityTypeId` do domínio OPM (C7) no portal do cliente. Fornecido na ativação. |
| `BITRIX_IMPORT_PAGE_SIZE` | Tamanho de página das leituras (default e máximo `50`). |

O import só existe como capacidade quando **as duas** condições valem:

1. `integrations.bitrix.mode = read_only` (o seed mantém `mock`; a troca é uma
   decisão de cutover, não um default), e
2. a credencial está presente no ambiente.

O gate é avaliado **no momento em que o job roda**, não só na chamada HTTP. Um
job enfileirado pelo scheduler, ou uma retentativa do BullMQ que executa depois
de o modo ser rebaixado, encontra o gate fechado e registra `job_run` com status
`skipped` — sem ler o Bitrix. O `409` (sem modo) e o `503` (sem credencial) do
endpoint são apenas feedback síncrono para quem chamou, não a garantia.

```bash
# Enfileira o import (admin apenas); o worker precisa de JOBS_ENABLED=true:
curl -si -X POST http://127.0.0.1:3001/integrations/bitrix/import \
  -b cookies.txt -H "origin: http://localhost:3000"
```

O job é **idempotente**: cada registro é espelhado por `(domain, external_id)`
com um fingerprint estável do payload, então reimportar dados iguais não escreve
nada (`unchanged`). Registros sem id são contados como `skipped` — nunca
descartados em silêncio. Cada execução alimenta `job_runs`.

Smoke de idempotência contra o Postgres do Compose (também roda na CI):

```bash
pnpm --filter @plugga/api test:bitrix
```

## Qualidade e CI

A CI executa em pull requests e em pushes para `develop` e `main`, usando o lockfile e os
mesmos comandos raiz:

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Com a API de teste isolada em execução, `pnpm --filter @plugga/web test:e2e`
verifica o artefato de produção e exige `pnpm build` antes. A suíte recusa uma
porta ocupada; não reutiliza o servidor de desenvolvimento do André.
`PLAYWRIGHT_BASE_URL` permite indicar outro servidor de teste, que deve executar
o artefato de produção para os testes da ficha do lead.

O preview de tarefas temporárias fica somente em desenvolvimento e teste.
`pnpm --filter @plugga/web test:atividades-dev` preserva seu fluxo completo em
Next DEV na porta 3220, com saída ignorada em `dist/atividades-e2e`. Ele usa a
API de teste já iniciada em 3221; `API_INTERNAL_URL` permite escolher outra,
como a API efêmera da CI em 3001. Nenhuma dessas suítes inicia ou reseta banco.

## Segurança e escopo do Bloco A

- `.env.example` contém somente placeholders. Nunca versione `.env`, tokens,
  senhas, webhooks, chaves, endpoints reais ou dados pessoais.
- Integrações são registros/adapters `mock`, com uma exceção explícita: o
  **Bitrix Migrator** tem adapter de **leitura real** em modo `read_only`
  (ADR-0009), gated por modo + credencial. Não existe adapter de **escrita**
  para nenhuma integração.
- WhatsApp e Telegram nunca enviam mensagens. Uma rota mock pode validar e
  auditar localmente, mas é um no-op de entrega.
- Jobs são somente inventário mock. Não há pause, retry, migração ou controle de
  cron real.
- `event_log` e `agent_actions` são trilhas append-only.
- Auth/RBAC é **real e self-hosted** (sessão em Postgres, Argon2id, RBAC por
  papel — ADR-0008); nenhum SaaS de identidade é usado. O antigo stub por header
  permanece apenas como escape hatch local sob `DEV_AUTH_ENABLED`.

Leia [AGENTS.md](AGENTS.md) antes de contribuir. Qualquer evolução
para integração real ou escrita exige revisão técnica e aprovação explícita de
cutover por domínio.
