# Guia rápido

Os comandos do dia a dia, na ordem em que aparecem.

> **Esta publicação não executa a migração SeaweedFS → RustFS.** Antes de copiar
> o código para a aplicação, o workflow confere containers, volume, endpoint e
> acesso ao balde legado. Se a produção ainda usa SeaweedFS ou outro volume,
> o deploy para sem alterar os serviços. Nesse caso, conclua a transição descrita
> em "Publicar em produção" antes de repetir a publicação.

---

## Começar o dia

Abra o **Docker Desktop**, depois:

```bash
cd ~/Projects/plugga-os
docker compose up -d postgres redis rustfs rustfs-provisiona
pnpm dev
```

O sistema fica em <http://localhost:3000>.

O que cada contêiner faz:

| | |
|---|---|
| `postgres` | o banco — porta **55432** |
| `redis` | filas de trabalho em segundo plano — porta **56379** |
| `rustfs` | guarda as faturas enviadas — painel em <http://localhost:59001> |
| `rustfs-provisiona` | cria os baldes locais e encerra; é normal ele sair |

**As portas são altas de propósito.** As padrão — 5432, 6379, 1025, 8025, 9000,
9001 — estão ocupadas pelos túneis para a VPS, então nelas `localhost` é
produção. Ver "O túnel para a VPS", no fim.

A API e o site **não** vão no Docker: rodam com `pnpm dev` para recarregar sozinhos quando você salva um arquivo.

Para testes locais, use `EMAIL_PROVIDER=noop` e um cofre de e-mail vazio.
Com `noop` ou `brevo`, o Resend do cofre continua prioritário, seguido do
Brevo do cofre e do ambiente. Mantenha a chave mestra do cofre e, enquanto
`EMAIL_PROVIDER=brevo`, mantenha também `BREVO_API_KEY` para a API iniciar.

Para trocar a chave do Resend, configure `EMAIL_PROVIDER=resend` e
`RESEND_API_KEY` no ambiente secreto do servidor. Defina `EMAIL_FROM_NAME`
e `EMAIL_FROM_ADDRESS` com o domínio verificado e recrie o contêiner da API.
O envio passa a usar a chave e o remetente do ambiente sem apagar o cofre.
Voltar a `brevo` ou `noop` pode reativar as credenciais antigas.

---

## Terminar o dia

```bash
docker compose down
```

Os dados ficam salvos. No dia seguinte, `up -d` de novo e está tudo lá.

---

## Ambiente de teste isolado

Os testes que usam banco nunca reutilizam `plugga_os`. O ambiente resetável usa
`plugga_os_test` em `127.0.0.1:55433` e Redis em `127.0.0.1:56380`:

```bash
pnpm test:infra:up                  # sobe Postgres/Redis de teste
pnpm test:infra:reset               # recria e aplica migrações
pnpm test:migrations:from-zero      # recria, migra, semeia e verifica o banco
pnpm test:infra:down                # encerra o ambiente de teste
```

Os helpers recusam banco diferente de `plugga_os_test`; a CI usa o mesmo nome
em serviço efêmero. As portas 5432/6379/9000/9001 continuam proibidas em
desenvolvimento e teste porque podem ser túneis para Produção.

---

## Trabalhar

### Mudou o banco de dados

```bash
pnpm --filter @plugga/api db:migrate    # cria a migração e aplica aqui
```

À vontade: é a sua máquina. Se quebrar, veja "recomeçar do zero" abaixo.

### Antes de commitar

```bash
pnpm lint && pnpm typecheck && pnpm test
```

Os três precisam passar. O GitHub roda isso e mais: varredura de segredos e de dado de cliente, auditoria de dependências, migrações do zero, as suítes de integração (Postgres, Redis, BullMQ), os testes dos scripts de `ops/`, o e2e do web contra a API, o `shellcheck` dos scripts e o build das imagens Docker (sem publicar). O typecheck da API inclui os testes (`apps/api/tsconfig.test.json`).

### Commit e envio

```bash
git add .
git commit -m "descrição do que mudou"
git push
```

### O corpus de faturas

O leitor e a auditoria de faturas (módulo `energy-efficiency`, pacote
`auditoria-oraculo`, scripts e testes de corpus) foram removidos da árvore na
trabalho anterior: carregavam dado real de cliente. Uma implementação futura
deve usar fixtures sintéticas desde o início (faixas em
`scripts/dados-sinteticos.mjs`). O balde `plugga-corpus-faturas` e o
script `ops/prepara-corpus.sh` continuam existindo na VPS; o conteúdo do balde só
sai por decisão do dono.

As chaves ficam em `/root/.plugga-corpus.env` na VPS. São duas: a de **leitura**
vai para os secrets `CORPUS_LEITOR_ACCESS_KEY`/`CORPUS_LEITOR_SECRET_KEY` do
GitHub, que o job de corpus da CI usa; a de **escrita** fica com quem publica
fixture e não vai para secret nenhum — chave de escrita guardada num lugar que
nada automatizado usa é só uma coisa a mais para vazar. Criar tudo isso de novo:
`ops/prepara-corpus.sh` (idempotente; ensaio: `bash ops/prepara-corpus.test.sh`).

---

## Publicar em produção

```bash
./ops/publicar.sh
```

> **Proteção ligada em 2026-10-06:** a `main` exige PR e o check de CI, não aceita push forçado e vale também para administradores; a publicação sai só pelo botão `Run workflow` do workflow `Deploy`, clicado pelo dono (desde 2026-12-23; antes era a aprovação do ambiente `production`, que o GitHub não oferece em repositório privado neste plano).
>
> **Fluxo de branches.** O André trabalha e faz commits diretamente na `develop`, que também serve ao localhost e não publica nada. O push para `origin/develop` roda a CI. A `main` é produção e só recebe um PR de promoção `develop` → `main`, aprovado pelo dono. Antes de promover, confira que a `develop` contém apenas trabalho pronto para produção.

Um comando. Ele publica o que está na **`main` do GitHub** — então commit e push primeiro.

> **`publicar.sh` é o caminho de emergência.** O caminho normal é o botão: um push na `main` roda a CI e, com ela verde, o dono abre **Actions > Deploy > Run workflow** no GitHub, deixa a branch `main`, escreve `PUBLICAR` e confirma. Sem o clique, nada é publicado. Antes de tocar no servidor, o workflow confere que é a `main` deste repositório e que a CI passou naquele commit; se não, recusa e diz o motivo. Se a `main` avançar depois do clique, ele sai sem publicar. O `publicar.sh` mantém a mesma regra de fundo: só aceita uma referência que já esteja na história da `origin/main`, isto é, código que passou pela revisão e pela CI.
>
> **Uma publicação por vez.** `publicar.sh` e `deploy.sh` usam a mesma trava (`/var/lock/plugga-deploy.lock`). Se já há uma em andamento, a segunda recusa na hora, com a mensagem "Já existe uma publicação em andamento". Espere terminar e rode de novo; a trava solta sozinha quando o processo acaba, mesmo em erro.

O que acontece, nesta ordem:

```
0. confere os três logins   se faltar algo, para sem tocar em nada
1. backup do banco          existe de onde voltar
2. marca a versão atual     reverter fica instantâneo
3. constrói as imagens
4. pausa API/web, faz backup final, migra, configura os papéis
   e confere os três logins com o validador da API
5. sobe api e web
6. teste de fumaça          volta atrás sozinho se reprovar
                            (salvo na publicação que liga o RLS: aí para e avisa)
```

Para só conferir os logins, sem publicar nada: `sudo /opt/plugga-os/ops/deploy.sh --so-conferir`.

Leva alguns minutos, quase tudo na construção das imagens.

**Se a publicação falhar depois da pausa**, o script só restaura as imagens
anteriores quando o banco continua compatível. Se já houver negócio sem cliente,
se a consulta falhar ou se faltar uma imagem anterior, preserva as tags atuais e
tenta reativar a versão atual, registrando a necessidade de intervenção. O banco
**não** é restaurado automaticamente — isso é decisão sua, porque apagaria
gravações posteriores ao backup.

Antes das migrations, API/web são paradas após o build e é feito um backup final.
A sonda posterior usa o papel da aplicação para conferir as permissões necessárias
do CRM, sem ler dados pessoais nem executar `GRANT`. Se faltar permissão, o erro
interrompe a publicação antes de receber tráfego novo.

### Primeira publicação com os três logins do banco (RLS)

A partir da versão com o isolamento por RLS (migration `20261106010000`), a
aplicação conecta ao banco com **três logins**, um para cada parte, e cada um só
alcança o que é dele:

| Login (sugestão) | Variável no `.env` | Para quê |
| --- | --- | --- |
| `plugga_rt_app` | `APP_DB_USER` e `APP_DB_PASSWORD` | o sistema em si (telas, negócio) |
| `plugga_auth_app` | `AUTH_DATABASE_URL` | login, sessões e equipe |
| `plugga_jobs_app` | `JOBS_DATABASE_URL` | tarefas em segundo plano |

Hoje a produção usa um login só, o `plugga_app`. **Ele não serve para nenhum
dos três**: vem de antes do RLS, tem permissões diretas em todas as tabelas, e a
API recusa subir com ele. Por isso os três logins são novos. O `plugga_app`
fica onde está na primeira publicação, só deixa de ser usado (ver o fim desta
seção).

**Faça isto antes de clicar em publicar no GitHub.** Leva uns 10 minutos.

1. **Entre na VPS e abra o banco como dono:**

   ```bash
   ssh plugga-vps
   cd /opt/plugga-os
   docker exec -it plugga-os-postgres-1 psql -U plugga_os -d plugga_os
   ```

2. **Crie os três logins, sem nenhum poder extra.** Cole no `psql`:

   ```sql
   CREATE ROLE plugga_rt_app   LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
   CREATE ROLE plugga_auth_app LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
   CREATE ROLE plugga_jobs_app LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
   ```

   Não dê `GRANT` nenhum: a publicação dá a cada login o grupo certo, depois de
   migrar o banco.

3. **Gere uma senha forte para cada um e grave no banco.** Num **segundo**
   terminal na VPS, gere as três senhas (hexadecimal, para não precisar de
   cuidado na URL):

   ```bash
   openssl rand -hex 32   # rode três vezes, uma por login
   ```

   No `psql`, defina cada senha com `\password`. Ele pergunta a senha sem
   mostrar e não grava no histórico:

   ```sql
   \password plugga_rt_app
   \password plugga_auth_app
   \password plugga_jobs_app
   \q
   ```

4. **Guarde o `.env` de hoje e ponha os três logins no novo.** A cópia é o que
   faz a versão anterior voltar, se for preciso (ela precisa do `plugga_app`):

   ```bash
   cp /opt/plugga-os/.env /opt/plugga-os/.env.antes-rls
   chmod 600 /opt/plugga-os/.env.antes-rls
   nano /opt/plugga-os/.env
   ```

   No `.env`, troque as linhas do login da aplicação e acrescente as duas URLs,
   com as senhas geradas:

   ```bash
   APP_DB_USER=plugga_rt_app
   APP_DB_PASSWORD=SENHA_DO_RT
   AUTH_DATABASE_URL=postgresql://plugga_auth_app:SENHA_DO_AUTH@postgres:5432/plugga_os?schema=public
   JOBS_DATABASE_URL=postgresql://plugga_jobs_app:SENHA_DO_JOBS@postgres:5432/plugga_os?schema=public
   ```

   O host é `postgres`, o nome do serviço no compose, e não `localhost`. Depois:
   `chmod 600 /opt/plugga-os/.env`. As senhas não vão para o repositório, nem
   para mensagem, nem para print.

5. **Confira, sem publicar nada.** O `--so-conferir` só chega à VPS com a
   própria publicação, então, nesta primeira vez, leve os dois arquivos da sua
   máquina, a partir da `develop`:

   ```bash
   # na sua máquina, na pasta do projeto
   ssh plugga-vps 'mkdir -p /tmp/conferir-logins'
   scp ops/deploy.sh ops/lib-papeis.sh plugga-vps:/tmp/conferir-logins/
   ssh plugga-vps 'sudo bash /tmp/conferir-logins/deploy.sh --so-conferir; rm -rf /tmp/conferir-logins'
   ```

   Esperado: `conferência ok: os três logins estão prontos; nada foi alterado`.
   Se aparecer um problema, ele vem com o pool e o que falta:

   | Mensagem | O que fazer |
   | --- | --- |
   | `AUTH_DATABASE_URL ausente no .env` (ou `JOBS_…`) | passo 4 |
   | `o login … não existe no banco` | passo 2, com o mesmo nome do `.env` |
   | `o login … não conectou com a senha do .env` | passo 3 de novo para esse login, ou corrija o `.env` |
   | `tem permissão direta antiga` / `recebe permissões padrão` | o `.env` aponta um login antigo (como o `plugga_app`): use os novos |
   | `precisam ser distintos` | três logins diferentes, um por variável |

6. **Só então publique** pelo botão no GitHub. A publicação confere tudo de
   novo no passo 0, antes de parar qualquer coisa.

**Se a publicação falhar depois de parar a aplicação.** Nesta publicação, a
que liga o RLS, o script **não** volta a versão anterior sozinho: o `.env` já
aponta os três logins novos, que ela não sabe usar, e depois da migração ela nem
enxergaria o banco. Ele para a api e a web e diz em qual caso você está:

- **"O banco ainda NÃO recebeu o RLS"** (falhou antes da migração, por
  exemplo no backup final): o banco não mudou. Ou corrija e publique de novo,
  ou volte a versão anterior sem tocar no banco:

  ```bash
  cd /opt/plugga-os
  cp .env.antes-rls .env
  docker tag plugga-os-api:anterior plugga-os-api:latest
  docker tag plugga-os-web:anterior plugga-os-web:latest
  docker compose up -d api web
  ```

- **"O banco JÁ recebeu o RLS"**: o caminho normal é corrigir e publicar de
  novo (por exemplo, um login). Voltar tudo exige restaurar o backup final
  que a mensagem mostra (`diario/<nome>`, seção "Recuperação de desastre"),
  depois o `.env.antes-rls` e as imagens anteriores, com os mesmos comandos
  acima. Restaurar o banco apaga o que foi gravado depois do backup, então é
  decisão sua.

- **"Não foi possível saber se o banco recebeu o RLS"** (o banco não respondeu
  na hora da falha): com o banco de pé de novo, confira antes de escolher um
  dos dois caminhos acima. `1` = já recebeu; `0` = ainda não:

  ```bash
  docker exec plugga-os-postgres-1 psql -U plugga_os -d plugga_os -Atc \
    "SELECT count(*) FROM _prisma_migrations WHERE migration_name = '20261106010000_isolamento_rls' AND finished_at IS NOT NULL"
  ```

**O `plugga_app`, depois.** Não apague o `plugga_app` na primeira publicação.
Quando a versão nova estiver estável por alguns dias, faça um backup e, num
passo à parte, no `psql` como dono:

```sql
REASSIGN OWNED BY plugga_app TO plugga_os;
DROP OWNED BY plugga_app;
DROP ROLE plugga_app;
```

O primeiro passa ao dono do banco qualquer objeto que o `plugga_app` tenha
criado, para que nada seja apagado; o segundo, então, só tira as permissões
dele; o terceiro apaga o login. Junto, apague a cópia antiga do `.env`, que tem
a senha dele: `rm /opt/plugga-os/.env.antes-rls`.

### Transição para RustFS: bloqueio desta release

O deploy sincroniza o `compose.yaml` e passa a API para `http://rustfs:9000`.
Criar baldes vazios não copia os objetos do volume do SeaweedFS nem suas
identidades e políticas. O teste de fumaça atual verifica login; ele não prova
que os arquivos antigos continuam acessíveis. André deve autorizar e acompanhar
esta mudança de infraestrutura antes de liberar a publicação.

O passo `Conferir armazenamento antes da publicação` roda antes do rsync. Ele
exige o RustFS atual no volume `plugga-os_rustfs_data` e o mesmo endpoint da nova
configuração. Readiness e HEAD do balde legado comprovam continuidade de acesso;
não substituem a comparação integral dos objetos durante uma migração.

1. **Ensaiar com dados sintéticos.** Em ambiente isolado, copiar objetos entre
   os dois servidores S3 e testar leitura, upload, download, geração de proposta,
   backup e reversão. Ensaiar as migrations sobre uma base sintética da versão
   anterior com negócios existentes, não apenas sobre um banco vazio. Conferir
   os perfis migrados, as permissões do papel da aplicação e a duração dos locks
   exclusivos em `deals` antes de definir a janela.
2. **Guardar a origem e uma cópia restaurável.** Registrar as imagens, o compose
   anterior e os volumes exatos do projeto. Fazer backup coerente do banco e dos
   objetos para um destino independente da VPS e provar a restauração em ambiente
   aprovado; dados reais não descem para Local Dev/Test. Não apagar o volume
   `seaweedfs_data` nem usar `down -v`.
3. **Preparar o destino sem trocar o tráfego.** Subir o RustFS em rede interna
   ou portas alternativas: o SeaweedFS ainda pode ocupar as portas publicadas.
   Criar todos os baldes de origem e o balde de documentos. Conferir as credenciais
   da API, do backup e dos demais consumidores; recriar as identidades restritas
   e testar suas permissões com suas próprias chaves. Segredos ficam em arquivos
   protegidos, fora do Git, dos logs e do PR.
4. **Copiar e conferir os objetos.** Preservar balde, chave e metadados necessários
   à leitura. Guardar o manifesto em local protegido e comparar o conjunto de
   chaves, quantidade e bytes por balde, além do SHA-256 do conteúdo lido na origem
   e no destino. Divergência impede o corte; apenas contagem ou ETag não basta.
5. **Fazer o corte sem escritas concorrentes.** Pausar uploads e escritas no CRM,
   esperar operações em curso e fazer a cópia final com a mesma conferência.
   A pausa começa antes de `db:migrate:deploy` e termina depois de a nova API estar
   pronta: a versão antiga ainda não grava perfis de lead e não pode criar negócios
   depois do preenchimento dos registros antigos. Só então aplicar o compose e
   apontar os consumidores para o destino validado.
   `STORAGE_BUCKET` deve ser igual na API e no provisionador. Se seu valor diferir
   de `plugga-arquivos`, ajustar `ops/backup/baldes.txt` e a política de leitura do
   backup para o nome efetivo.
6. **Atualizar e provar as rotinas operacionais.** Conferir qual script o cron
   executa, inclusive `/root/backup-plugga.sh`: sincronizar o repositório não
   atualiza automaticamente essa cópia. Atualizar os endpoints e o formato do
   ambiente do backup externo conforme a seção Backup. Provar leitura de um
   arquivo antigo, envio e download de um documento sintético, geração de PDF e
   um novo backup restaurável antes de retomar os escritores.
7. **Manter um retorno concreto.** Preservar o compose, as imagens, as credenciais
   e o volume anteriores até o aceite. O rollback automático troca só as imagens
   de API/web; ele não reverte armazenamento ou banco. Para voltar, pausar as
   escritas, reconciliar e conferir os objetos criados no RustFS após o corte e
   restaurar também o compose e os endpoints anteriores. Validar a compatibilidade
   do programa antigo com o banco migrado. Restaurar o banco exige decisão do André,
   pois pode descartar gravações posteriores ao backup.

O bloqueio só termina com o aceite do André e evidência das conferências e do
backup/restauração. Este guia não executa nem atesta essa transição em Produção.

### Login com o Google

Vem desligado (`GOOGLE_AUTH_ENABLED=false`) e é assim que deve ser publicado da
primeira vez. A ativação exige configurar as credenciais, validar o login e ter um
plano de reversão; desligar a flag preserva os vínculos já criados.

**O que falta é só o `.env`.** Desde 2026-08-11 o `compose.yaml` sobe junto com
o código, então as linhas `GOOGLE_*` chegam à VPS pela publicação — não se edita
mais o compose de lá à mão. O que continua sendo manual é o `.env`, que é o
único arquivo preservado: preencha nele os valores e recrie os dois serviços.
Um contêiner só enxerga o que o compose declara, e o compose já declara.

Para desligar de volta, em `/opt/plugga-os`:

```bash
# GOOGLE_AUTH_ENABLED=false no .env, depois:
docker compose up -d --force-recreate api web
```

O botão some, a rota recusa, e o login por e-mail e senha nunca dependeu disso.
Não apague a tabela `user_identities` — os vínculos são aditivos e jogá-los fora
só dificulta voltar atrás.

---

## Quando algo dá errado

### Recomeçar o banco local do zero

```bash
docker compose down -v          # apaga os dados locais
docker compose up -d postgres redis rustfs rustfs-provisiona
pnpm --filter @plugga/api db:migrate:deploy
pnpm --filter @plugga/api db:seed
```

O `down -v` apaga só o que é local: os volumes têm o nome do projeto `plugga-os`
desta máquina e não alcançam a VPS.

### Dados de Produção não descem para desenvolvimento

Não restaure dumps brutos de Produção em Local Dev ou Local Test. Esses
ambientes usam dados sintéticos. Uma necessidade excepcional de diagnóstico
deve ser resolvida com telemetria, API de leitura segura ou dataset
irreversivelmente anonimizado sob aprovação explícita; o procedimento antigo
com `pg_restore --clean` foi removido por conflitar com a política de dados e
por tornar um erro de porta destrutivo.

### Olhar produção

```bash
ssh plugga-vps 'docker logs plugga-os-api-1 --tail 50'    # o que a API registrou
ssh plugga-vps 'docker compose -f /opt/plugga-os/compose.yaml ps'
```

### Voltar a versão anterior à mão

> Logo depois da publicação que liga o RLS (`20261106010000`), a versão
> anterior precisa do `.env.antes-rls` de volta e, se o banco já foi migrado,
> do backup final restaurado antes (ver "Primeira publicação com os três logins
> do banco").

```bash
ssh plugga-vps 'cd /opt/plugga-os
  docker tag plugga-os-api:anterior plugga-os-api:latest
  docker tag plugga-os-web:anterior plugga-os-web:latest
  docker compose up -d api web'
```

---

## O túnel para a VPS

Há **dois** túneis SSH desta máquina para a VPS. O permanente é um serviço do
sistema (`br.app.plugga.tunnel`); o do armazenamento costuma ser aberto à mão. Juntos
eles ocupam, em `localhost`:

```
5432         banco de produção
6379         redis de produção
9000 / 9001  reservadas ao túnel do armazenamento de produção — inclusive o balde dos backups
             (na VPS o RustFS escuta em 59000/59001, só em 127.0.0.1)
```

Nessas quatro portas, **`localhost` é produção**. É contraintuitivo e não aparece
em lugar nenhum do `.env` a não ser que se saiba procurar.

**A defesa é a numeração, não a atenção.** O stack local sobe na faixa 5xxxx
(55432, 56379, 59000, 59001) e é para lá que o `.env` aponta.
Assim os dois mundos coexistem sem disputar porta, e esquecer de subir o Docker
dá erro de conexão — não uma escrita silenciosa em produção.

O `db:migrate` recusa qualquer uma das seis portas acima em `127.0.0.1`, com
mensagem dizendo o porquê. Antes ele só conferia se o host era `localhost`, o
que aprovava produção e ainda dizia "only permits a local database".

> **Histórico:** em 2026-08-08 dados foram apagados exatamente por isso — o
> `DATABASE_URL` apontava para `localhost:5432` sem Docker local rodando.

Para desligar o túnel permanente enquanto trabalha:

```bash
launchctl unload ~/Library/LaunchAgents/br.app.plugga.tunnel.plist   # desliga
launchctl load  ~/Library/LaunchAgents/br.app.plugga.tunnel.plist    # liga
```

O do armazenamento é um processo avulso; para conferir se está de pé e derrubá-lo:

```bash
pgrep -af "9000:127.0.0.1:9000"     # mostra o túnel do armazenamento
pkill -f "9000:127.0.0.1:9000"      # derruba
```

---

## Armazenamento de arquivos (baldes)

Os arquivos enviados (faturas, cotações, evidências de obra) ficam no RustFS.
**Não há variável de balde**: o balde é `{empresa}-{departamento}`, derivado do
cadastro em `packages/shared/src/organization.ts`.

| Balde | O que guarda |
|---|---|
| `plugga-comercial-clientes` | CRM da Plugga |
| `plugga-energia-opm` | Energia: faturas e estudos de eficiência energética |
| `plugga-produto-tecnologia` | Eletromobilidade (PluggaMob) |
| `plugga-suprimentos` | Suprimentos da Plugga (ainda sem arquivos; as cotações de compras seguem em `plugga-financeiro`) |
| `plugga-financeiro` | Financeiro da Plugga, inclusive cotações de compras |
| `waze-comercial-obras` | CRM da Waze |
| `waze-engenharia-obras` | Engenharia e Obras da Waze: evidências de obra |
| `waze-suprimentos` | Suprimentos da Waze (ainda sem arquivos; as cotações de compras seguem em `waze-financeiro`) |
| `waze-financeiro` | Financeiro da Waze, inclusive cotações de compras |
| `plugga-backups` | Cópias do banco (credencial própria, expiração em 30 dias/1 ano) |
| `plugga-corpus-faturas` | Material de teste das distribuidoras (fora do git) |

O `rustfs-provisiona` do compose cria todos eles; um teste (`compose-baldes.spec.ts`)
falha se um departamento novo do cadastro ficar sem balde.

**Preparar o que mora nos baldes de sistema**, na VPS (idempotente, ensaiado localmente):

```bash
ops/prepara-backup.sh    # usuário restrito e expiração do balde plugga-backups
ops/prepara-corpus.sh    # chaves de leitura e de escrita do balde do corpus
```

Não use `mc admin user` nem `mc admin policy`: o `mc` foi descontinuado e, de qualquer
forma, nunca falou com esse servidor por essa via. Os scripts acima criam os usuários
pela própria API administrativa do RustFS, assinada SigV4 em
`apps/api/scripts/provisionar-identidade-storage.mjs` (sem `mc admin`), e o resultado é
provado com a credencial de cada um, não presumido. Ensaios locais: `bash
ops/prepara-backup.test.sh` e `bash ops/prepara-corpus.test.sh`.

---

## Backup

Roda sozinho todo dia às 00:10 (horário de Manaus) e guarda no balde `plugga-backups`
do armazenamento da VPS.
Não precisa fazer nada. Para conferir que está funcionando:

```bash
ssh plugga-vps 'tail -5 /var/log/plugga-backup.log'
```

Para forçar um backup agora:

```bash
ssh plugga-vps '/root/backup-plugga.sh'
```

> **Ação do André na VPS (2026-11).** O `mc` da MinIO (imagem Docker e binário) foi retirado de
> todos os canais oficiais; `ops/backup-plugga.sh`, `ops/prepara-backup.sh`, `ops/prepara-corpus.sh`,
> `ops/backup-externo.sh` e `ops/restaurar-teste.sh` passaram a usar o `aws-cli` oficial
> (`amazon/aws-cli`, fixado por digest) — nada a instalar na VPS, o Docker baixa a imagem na
> primeira execução. Antes de atualizar a VPS, confira se o backup diário já estava quebrado:
> `docker images | grep minio/mc` (vazio = a imagem não está em cache local; se o
> `backup-plugga.sh` de hoje rodou com sucesso, algo ainda a tem). Depois de atualizar:
> 1. reescreva `/root/.plugga-backup-externo.env` (modo 600) no formato novo, abaixo;
>    `/root/.plugga-backup.env` (`BACKUP_ACCESS_KEY`/`BACKUP_SECRET_KEY`) não muda;
> 2. force um backup (`ssh plugga-vps '/root/backup-plugga.sh'`) e confira o log;
> 3. rode `ops/restaurar-teste.sh --externo` uma vez para provar que o backup externo novo
>    também restaura, antes de confiar na rotina automática.
>
> Formato novo de `/root/.plugga-backup-externo.env`:
> ```
> ORIGEM_ENDPOINT=http://rustfs:9000
> ORIGEM_ACCESS_KEY=<chave de leitura dos baldes, do prepara-backup.sh/.env atual>
> ORIGEM_SECRET_KEY=<idem>
> DESTINO_ENDPOINT=https://s3.<região>.backblazeb2.com
> DESTINO_REGIAO=<região do bucket B2, ex. us-west-002>
> DESTINO_ACCESS_KEY=<chave de ESCRITA do B2>
> DESTINO_SECRET_KEY=<idem>
> DESTINO_BALDE=<bucket do B2>
> DESTINO_LEITURA_ACCESS_KEY=<chave de LEITURA do B2>
> DESTINO_LEITURA_SECRET_KEY=<idem>
> HEARTBEAT_URL=<inalterado>
> ```
> Antes, essas chaves vinham embutidas numa URL (`DESTINO_URL=https://chave:segredo@...`); o
> `aws-cli` exige endpoint, chave, segredo e **região** separados (a região entra na assinatura
> da requisição, o que o `mc` não exigia).

### Backup externo

Além do backup local, existe o **backup externo cifrado** (`ops/backup-externo.sh`): banco
e arquivos de negócio saem da VPS para um bucket B2 privado, cifrados com `age` para dois
destinatários. Formato completo em `ops/backup-formato.md`.

```text
b2://<bucket>/diario/AAAA/MM/plugga-os-AAAAMMDDTHHMMSSZ.tar.age
b2://<bucket>/diario/AAAA/MM/plugga-os-AAAAMMDDTHHMMSSZ.manifesto.json
b2://<bucket>/mensal/AAAA/...        # um por mês, retido por 12 meses
```

- **Quem lê:** só quem tem uma chave privada `age`: a do **dono** (guardada offline, nunca na
  VPS) ou a de **teste** (`/root/.plugga-restauracao.key`, só na VPS, para a restauração semanal).
- **Quem escreve:** a VPS, com uma chave do B2 que **só grava**. Quem invade a VPS não apaga nem
  lê o histórico.
- **Segredos:** ficam em arquivo de ambiente de modo 600 (`/root/.plugga-backup-externo.env`),
  nunca na linha de comando.
- **Alerta:** cada rotina manda um ping de sucesso (e `/fail` em erro) ao serviço de
  heartbeat; sem ping em 26 h (diária) ou 8 dias (semanal), o alerta dispara.
- **Prova de que restaura:** `ops/restaurar-teste.sh --externo` baixa o mais recente,
  confere SHA-256 e manifesto, decifra com a chave de teste, restaura num Postgres descartável
  e compara linhas por tabela e objetos por balde. Roda toda semana e registra em
  `/var/log/plugga-restaura-teste.log`.

Ensaios locais (sem VPS, sem Docker, sem B2): `bash ops/backup-externo.test.sh`,
`bash ops/restaurar-teste.test.sh` e `bash ops/instala-agendamentos.test.sh`.

## Recuperação de desastre

Quando usar: a VPS foi perdida ou está irrecuperável. **Metas: voltar em até 4 horas, perdendo
no máximo 24 horas de dados** (o último backup diário).

> Este roteiro foi escrito a partir do formato do backup e dos scripts testados, mas **ainda
> não foi ensaiado com a chave do dono, num servidor limpo e com o B2 real** (tarefa T064).
> Até esse ensaio, o tempo real não é conhecido. Faça o ensaio uma vez, com calma, e anote o
> resultado na tabela do fim desta seção.

**O que você precisa ter em mãos** (antes de começar, não durante o desastre):

1. A **chave privada `age` do dono** (arquivo guardado offline). Sem ela e sem a de teste, o
   backup não abre. Confira agora onde ela está.
2. Uma **chave de leitura do B2** e o nome do bucket (cofre de senhas do dono).
3. Acesso ao repositório `zynox-ia/plugga-os` e ao DNS do domínio.

**Passo a passo**

1. **Servidor novo.** Instale Docker, `git`, `age` e `postgresql-client`. Clone o repositório:

   ```bash
   git clone https://github.com/zynox-ia/plugga-os.git && cd plugga-os
   ```

2. **Arquivos de ambiente.** Recrie o `.env` de produção a partir do cofre de senhas (o modelo
   é o `.env.example`) e o `/root/.plugga-backup-externo.env` com `DESTINO_ENDPOINT`,
   `DESTINO_REGIAO`, `DESTINO_LEITURA_ACCESS_KEY`, `DESTINO_LEITURA_SECRET_KEY` e `DESTINO_BALDE`
   (formato completo na seção "Backup externo" acima). Modo 600 nos dois.

3. **Baixar o backup mais recente.** Com a chave de leitura, pegue o `.tar.age` e o
   `.manifesto.json` do mesmo nome em `diario/` (ou do `mensal/` se precisar voltar mais).
   Se o último estiver corrompido, use o dia anterior; é o motivo de existirem vários.

4. **Conferir e abrir.** Na pasta dos dois arquivos:

   ```bash
   sha256sum plugga-os-AAAAMMDDTHHMMSSZ.tar.age    # tem de bater com "sha256" do manifesto
   age -d -i /caminho/da/chave-do-dono.key plugga-os-AAAAMMDDTHHMMSSZ.tar.age | tar -x
   ```

   Se o SHA-256 não bater, **pare**: o arquivo foi alterado ou corrompido; use outro dia.

5. **Provar que restaura antes de mexer em produção.** Ainda no servidor novo:

   ```bash
   RESTAURA_CHAVE_AGE=/caminho/da/chave-do-dono.key \
     ops/restaurar-teste.sh plugga-os-AAAAMMDDTHHMMSSZ.tar.age
   ```

   Ele restaura num Postgres descartável e compara tabelas, linhas e objetos com o manifesto.
   Só continue se terminar com `✓ restauração ok`.

6. **Subir a infraestrutura** (`docker compose up -d`: Postgres, Redis, RustFS e criação dos
   baldes) e **restaurar o banco** no Postgres de verdade:

   ```bash
   docker compose cp banco/plugga_os.dump postgres:/tmp/plugga_os.dump
   docker compose exec postgres pg_restore -U plugga_os -d plugga_os --clean --if-exists \
     --no-owner /tmp/plugga_os.dump
   ```

7. **Restaurar os arquivos.** O diretório `arquivos/<balde>/` do pacote tem um espelho de cada
   balde de negócio. Copie cada um de volta ao armazenamento com o `aws-cli`
   (`aws s3 sync arquivos/<balde> s3://<balde> --endpoint-url http://localhost:59000`), um balde
   por vez, e confira o número de objetos contra `"arquivos"` do manifesto.

8. **Subir o sistema:** `./ops/publicar.sh` (ou `docker compose --profile app up -d`). Confira
   `curl -fsS http://localhost:3001/health` e entre no sistema com um usuário real.

9. **DNS e agendamentos.** Aponte o domínio para o servidor novo e rode
   `ops/instala-agendamentos.sh` para voltar o cron, o Caddyfile e o backup externo. Depois
   de uma noite, confirme que o heartbeat voltou a receber o ping.

10. **Medir e registrar** o tempo total e a idade do backup usado (perda de dados).

**Se faltar a chave do dono:** a chave de teste só existe na VPS; se a VPS se foi, ela foi
junto. Sem a do dono, **não há como abrir o backup**. É por isso que ela precisa de uma
segunda cópia offline em outro lugar.

**Registro dos ensaios**

| Data | Quem | Backup usado (idade) | Tempo total | Resultado |
|---|---|---|---|---|
| (a preencher no primeiro ensaio) | | | | |
