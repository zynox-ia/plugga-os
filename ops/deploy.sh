#!/usr/bin/env bash
#
# Publica o Plugga OS na VPS.
#
# Roda **na VPS**, dentro de /opt/plugga-os, depois que o código novo já foi
# copiado para lá. Faz os seis passos na ordem que importa:
#
#   0. confere os três logins do banco (nada é tocado se faltar algo)
#   1. backup do banco
#   2. guarda a imagem atual, para poder voltar
#   3. constrói as imagens novas
#   4. pausa escritores, faz backup final, migra o banco, configura os papéis
#      e confere os três pools com o validador da API
#   5. sobe api e web
#   6. teste de fumaça — e volta atrás se falhar (salvo se esta publicação
#      aplicou o RLS ou a MIGRACAO_SEM_VOLTA: aí para e avisa, ver falha_publicacao)
#
# A ordem do 4 antes do 5 é a razão de este script existir. Em 2026-08-09 a
# migração foi aplicada de manhã e o aplicativo só à noite: o banco ficou com o
# esquema novo e o programa procurando uma tabela que não existia mais. Duas
# horas sem login, porque eram dois atos separados que dependiam de alguém
# lembrar da ordem. Aqui são um só.
#
# Antes de tudo (passo 0) confere os três logins do banco da aplicação: sem eles,
# a versão com RLS não sobe, e descobrir isso depois de parar a aplicação e migrar
# é tarde. `deploy.sh --so-conferir` roda só esse passo e não toca em nada: é o
# ensaio sem risco, para rodar na VPS antes de aprovar a publicação.
set -Eeuo pipefail

SO_CONFERIR=0
case "${1:-}" in
  "") ;;
  --so-conferir) SO_CONFERIR=1 ;;
  *) printf 'uso: %s [--so-conferir]\n' "$0" >&2; exit 2 ;;
esac

DIR_OPS=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck disable=SC1091
. "${DIR_OPS}/lib-papeis.sh"

# Uma publicação por vez: antes de qualquer passo, inclusive o backup. Conferir
# não publica nada e pode rodar ao lado de uma publicação.
if [ "$SO_CONFERIR" -eq 0 ]; then
  # shellcheck disable=SC1091
  . "${DIR_OPS}/lib-trava.sh"
  adquire_trava_de_deploy || exit 1
fi

cd /opt/plugga-os

SITE=${SITE_URL:-https://os.plugga.app.br}
BANCO=plugga_os
CONTEINER_BANCO=plugga-os-postgres-1
# A migração que liga o RLS: depois dela, a versão anterior do programa não funciona
# sobre este banco (ver falha_publicacao).
MIGRACAO_DO_ISOLAMENTO=20261106010000_isolamento_rls
# A partir desta, a versão anterior do programa não sobe mais sobre o banco (ver versao_anterior_nao_sobe).
MIGRACAO_SEM_VOLTA=20261221100000_perfil_da_pessoa

registro() { printf '\n\033[1m▸ %s\033[0m\n' "$*"; }
falhou() { printf '\n\033[31m✗ %s\033[0m\n' "$*" >&2; }

# Como dono, pelo socket do contêiner: sem senha na linha de comando.
psql_como_dono() {
  docker exec -i "$CONTEINER_BANCO" psql -U "$BANCO" -d "$BANCO" -X -A -t -q -v ON_ERROR_STOP=1 "$@"
}
# Conecta como o login, com a senha no stdin, pelo IP de rede do contêiner: é o
# caminho da API (o host `postgres`), que exige a senha (scram-sha-256). O
# 127.0.0.1 não serve: a imagem oficial confia no loopback e aceitaria qualquer senha.
conecta_como() {
  docker exec -i "$CONTEINER_BANCO" sh -c \
    'IFS= read -r PGPASSWORD; export PGPASSWORD; exec psql -h "$(hostname -i | cut -d" " -f1)" -U "$1" -d "$2" -X -A -t -q -c "SELECT 1"' \
    _ "$1" "$BANCO"
}

# ------------------------------------------------- 0. os logins da aplicação
registro "0/6 · conferindo os três logins do banco da aplicação"
if ! docker exec "$CONTEINER_BANCO" pg_isready -U "$BANCO" -d "$BANCO" >/dev/null 2>&1; then
  falhou "o banco (${CONTEINER_BANCO}) não está respondendo; nada foi alterado"
  exit 1
fi
if ! confere_logins_do_banco /opt/plugga-os/.env "$BANCO"; then
  falhou "os logins do banco não estão prontos para esta versão; nada foi alterado. Veja ops/GUIA.md, \"Publicar em produção\"."
  exit 1
fi
# O banco já tem o RLS? Lido aqui, antes de parar qualquer coisa: na publicação que o
# liga, uma falha depois de parar a aplicação não pode religar a versão anterior (ver
# reversao_bloqueada). Sem a resposta, não dá para decidir isso: para aqui.
if ! ISOLAMENTO_ANTES=$(psql_como_dono -c "$(sql_isolamento_aplicado)") || ! [[ $ISOLAMENTO_ANTES =~ ^[01]$ ]]; then
  falhou "não foi possível ler as migrations do banco; nada foi alterado"
  exit 1
fi
if [ "$ISOLAMENTO_ANTES" = "0" ]; then
  echo "  esta publicação liga o isolamento por RLS: se falhar depois de parar a aplicação, ela fica parada e o script avisa"
fi
if ! SEM_VOLTA_ANTES=$(psql_como_dono -c "$(sql_sem_volta_aplicada)") || ! [[ $SEM_VOLTA_ANTES =~ ^[01]$ ]]; then
  falhou "não foi possível ler as migrations do banco; nada foi alterado"
  exit 1
fi
if [ "$SEM_VOLTA_ANTES" = "0" ]; then
  echo "  depois de migrar, a versão anterior não sobe mais neste banco: se falhar dali em diante, o script avisa em vez de voltar sozinho"
fi
if [ "$SO_CONFERIR" -eq 1 ]; then
  registro "conferência ok: os três logins estão prontos; nada foi alterado"
  exit 0
fi

# ---------------------------------------------------------------- 1. backup
registro "1/6 · backup do banco"
if [ -x /root/backup-plugga.sh ]; then
  /root/backup-plugga.sh
else
  falhou "backup-plugga.sh não encontrado — publicar sem cópia é risco que não vale"
  exit 1
fi

# --------------------------------------------- 2. guarda a imagem para voltar
# Marcar a imagem atual é o que torna a reversão instantânea: sem isso, voltar
# significaria reconstruir a versão antiga, que leva minutos com o site fora.
registro "2/6 · guardando a versão atual para poder voltar"
for servico in api web; do
  if docker image inspect "plugga-os-${servico}:latest" >/dev/null 2>&1; then
    docker tag "plugga-os-${servico}:latest" "plugga-os-${servico}:anterior"
    echo "  plugga-os-${servico}:anterior marcada"
  fi
done

# ------------------------------------------------------------ 3. construção
registro "3/6 · construindo as imagens"
docker compose build api web

# -------------------------------------------------------------- 4. migração
# O papel da aplicação (plugga_app) não tem permissão para criar tabela — é a
# trava criada depois do incidente de perda de dados. Migração roda como dono,
# com a senha lida do próprio contêiner e nunca impressa.
registro "4/6 · preparando a janela de migração"
# `printenv` dentro do contêiner, não `docker inspect` com template split "=":
# o split cortava a senha no primeiro '=' — e senha gerada em base64 tem '='.
SENHA_DONO=$(docker exec plugga-os-postgres-1 printenv POSTGRES_PASSWORD || true)

if [ -z "$SENHA_DONO" ]; then
  falhou "não foi possível ler a credencial do dono do banco"
  exit 1
fi

# A senha entra numa URL: '@', ':', '/' ou '%' crus mudariam o sentido dela.
# Percent-encoding em bash puro porque é o único intérprete que este script
# garante na VPS — jq e python3 não são pressupostos em lugar nenhum daqui.
codifica_url() {
  local LC_ALL=C texto=$1 i c saida=
  for ((i = 0; i < ${#texto}; i++)); do
    c=${texto:i:1}
    case "$c" in
      [A-Za-z0-9._~-]) saida+=$c ;;
      *) printf -v c '%%%02X' "'$c"; saida+=$c ;;
    esac
  done
  printf '%s' "$saida"
}
SENHA_ENC=$(codifica_url "$SENHA_DONO")

# Um programa antigo não lê negócios novos sem cliente. Se não for possível
# provar a compatibilidade, preserva as tags atuais e tenta reativá-las.
recusa_reversao() {
  falhou "$1 Reversão automática recusada; intervenção do André necessária."
  if ! docker compose up -d --no-deps --no-build api web; then
    falhou "A versão atual também não subiu; reativação manual necessária."
  fi
  return 1
}

reativa_versao_anterior() {
  # Fecha a corrida entre conferir o banco e trocar as imagens, inclusive se
  # a versão nova já estava atendendo durante o teste de fumaça.
  docker compose stop api web || return 1
  local sem_cliente
  if ! sem_cliente=$(docker exec plugga-os-postgres-1 psql -U "$BANCO" -d "$BANCO" -Atqc \
    'SELECT EXISTS (SELECT 1 FROM deals WHERE client_id IS NULL);'); then
    recusa_reversao "Não foi possível conferir a compatibilidade do banco."
    return 1
  fi
  if [ "$sem_cliente" != "f" ]; then
    recusa_reversao "Há negócio sem cliente ou resposta de compatibilidade desconhecida."
    return 1
  fi
  for servico in api web; do
    if ! docker image inspect "plugga-os-${servico}:anterior" >/dev/null 2>&1; then
      recusa_reversao "A imagem anterior de ${servico} não está disponível."
      return 1
    fi
  done
  for servico in api web; do
    docker tag "plugga-os-${servico}:anterior" "plugga-os-${servico}:latest" || return 1
  done
  docker compose up -d --no-deps --no-build api web || return 1
  falhou "A versão anterior do programa voltou. O BANCO NÃO FOI REVERTIDO."
}

falha_publicacao() {
  local codigo=$1
  trap - ERR
  if reversao_bloqueada; then
    falhou "A publicação que liga o isolamento por RLS (${MIGRACAO_DO_ISOLAMENTO}) falhou."
    falhou "A versão anterior NÃO foi reativada: o .env já aponta os três logins novos, que ela não sabe usar. api e web ficam paradas."
    docker compose stop api web || true
    # Três estados: migrado (0), não migrado (1) e sem resposta do banco (2). Sem resposta,
    # não há como escolher a saída: dizer "não migrou" mandaria subir a versão antiga
    # sobre um banco talvez já migrado.
    local estado=0
    banco_ja_migrado_para_rls || estado=$?
    case "$estado" in
      0) falhou "O banco JÁ recebeu o RLS. Saídas: corrigir e publicar de novo; ou restaurar o backup final (${BACKUP_FINAL:-ver /root/backup-plugga.sh}), o .env.antes-rls e as imagens anteriores." ;;
      1) falhou "O banco ainda NÃO recebeu o RLS. Saídas: corrigir e publicar de novo; ou voltar o .env.antes-rls e as imagens anteriores, sem restaurar o banco." ;;
      *) falhou "Não foi possível saber se o banco recebeu o RLS: confira a _prisma_migrations (comando no GUIA) antes de escolher a saída. O backup final é ${BACKUP_FINAL:-o mais recente do backup-plugga.sh}." ;;
    esac
    falhou "Passo a passo em ops/GUIA.md, \"Primeira publicação com os três logins do banco\". Intervenção do André necessária."
    exit "$codigo"
  fi
  if versao_anterior_nao_sobe; then
    falhou "A publicação falhou depois de migrar o banco (${MIGRACAO_SEM_VOLTA}, ou sem resposta do banco)."
    falhou "A versão anterior NÃO foi reativada: ela não sobe sobre o banco migrado. api e web ficam como estão."
    falhou "Saídas: corrigir e publicar de novo; ou restaurar o backup final (${BACKUP_FINAL:-ver /root/backup-plugga.sh}) junto com as imagens anteriores. Intervenção do André necessária."
    docker compose ps --format 'table {{.Name}}\t{{.Status}}' || true
    exit "$codigo"
  fi
  falhou "A publicação falhou; tentando reativar a aplicação sem alterar banco ou armazenamento."
  if ! reativa_versao_anterior; then
    falhou "Recuperação automática incompleta; intervenção do André necessária. O banco não foi restaurado."
  fi
  exit "$codigo"
}

# O backup final e o backfill precisam da mesma janela sem escritores. O trap
# só começa aqui: falhar no build não interrompe a aplicação que está atendendo.
trap 'falha_publicacao "$?"' ERR
registro "4/6 · parando api/web e fazendo o backup final"
docker compose stop api web
SAIDA_BACKUP=$(/root/backup-plugga.sh)
printf '%s\n' "$SAIDA_BACKUP"
# "backup ok: diario/<nome> (...)": o destino é a saída se a publicação falhar depois.
BACKUP_FINAL=$(printf '%s\n' "$SAIDA_BACKUP" | sed -n 's/^backup ok: \([^ ]*\).*/\1/p' | tail -1)

# Dentro da rede do compose o host do banco é "postgres", que a trava do
# run-local-prisma aceita.
registro "4/6 · migrando o banco sem escritores"
docker compose run --rm --no-deps \
  -e NODE_ENV=production \
  -e ALLOW_PRODUCTION_MIGRATION=true \
  -e DATABASE_URL="postgresql://${BANCO}:${SENHA_ENC}@postgres:5432/${BANCO}?schema=public" \
  api pnpm db:migrate:deploy

# Cada login ganha o grupo do seu pool (a migração criou os grupos). O script valida
# os três antes de conceder e pode rodar de novo sem mudar nada.
registro "4/6 · configurando os papéis da aplicação"
configura_papeis_da_aplicacao ops/configurar-papeis-aplicacao.sql

# Confere os grants do papel da aplicação antes de aceitar tráfego novo.
docker compose run --rm --no-deps -T api node --input-type=module - --verificar-permissoes-crm < ops/verificar-permissoes-crm.mjs

# O mesmo validador que a API roda no boot, para os três pools: se reprovar aqui, a
# aplicação reprovaria ao subir. Melhor parar com ela parada e uma mensagem clara.
registro "4/6 · conferindo os três pools com o validador da API"
docker compose run --rm --no-deps -T api node --input-type=module - < ops/verificar-pools-do-banco.mjs

# ------------------------------------------------------------------ 5. subir
# Sem nomear serviço: agora que o compose.yaml é sincronizado do repositório,
# uma mudança no bloco de postgres/redis/rustfs chegaria ao arquivo e nunca aos
# contêineres — uma divergência mais silenciosa que a que acabamos de fechar.
#
# `--profile app` é obrigatório e não é zelo: api e web declaram
# `profiles: ["app"]`, e sem ele o compose sobe só a infraestrutura e deixa a
# aplicação de fora — o deploy passaria sem publicar nada.
#
# Isto não reinicia o que não mudou: o compose compara o `config-hash` de cada
# contêiner e só recria os divergentes. Conferido com `--dry-run` em produção
# em 10/08/2026, com os cinco serviços reportados como `Running`.
registro "5/6 · subindo a aplicação"
docker compose --profile app up -d

# -------------------------------------------------------- 6. teste de fumaça
# Três perguntas, nesta ordem: o site responde? a API responde? e o caminho até
# o banco está inteiro? A terceira é a que pegaria o problema de 2026-08-09 —
# senha errada devolvendo 401 prova que a consulta chegou ao banco e voltou.
# Um 500 aqui significa esquema e programa em desacordo.
registro "6/6 · teste de fumaça"
sleep 15

verifica() {
  local nome="$1" esperado="$2" obtido="$3"
  if [ "$obtido" = "$esperado" ]; then
    echo "  ✓ ${nome}: ${obtido}"
    return 0
  fi
  falhou "${nome}: esperado ${esperado}, obtido ${obtido}"
  return 1
}

ok=0
PAGINA=$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 "${SITE}/login" || echo 000)
verifica "página de login" "200" "$PAGINA" || ok=1

LOGIN=$(curl -s -o /dev/null -w '%{http_code}' --max-time 25 \
  -X POST "${SITE}/api/auth/login" \
  -H 'content-type: application/json' -H "origin: ${SITE}" \
  -d '{"email":"verificacao@deploy.local","password":"senha-errada-de-proposito"}' || echo 000)
verifica "login chega ao banco" "401" "$LOGIN" || ok=1

if [ "$ok" -ne 0 ]; then
  falhou "teste de fumaça reprovou"
  falha_publicacao 1
fi

trap - ERR
registro "publicado"
docker compose ps --format 'table {{.Name}}\t{{.Status}}' | grep -E 'api|web' || true
