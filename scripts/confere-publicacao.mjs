#!/usr/bin/env node
// Decide se o botão "Run workflow" do Deploy pode publicar. É o próprio
// deploy.yml que roda este arquivo; os testes exercitam a mesma função.
//
// A publicação é sempre um clique de quem tem escrita no repositório. Aqui só
// se confere o que foi pedido: a main, com confirmação e com a CI verde neste
// commit. Qualquer dúvida (sem execução, em andamento, API fora) recusa.
import { fileURLToPath } from "node:url";

export const CONFIRMACAO = "PUBLICAR";

/** `execucoes`: as execuções do ci.yml para o commit, como a API do GitHub devolve. */
export function avaliarPublicacao({ evento, ref, sha, confirmacao, repositorio, execucoes }) {
  const recusa = (motivo) => ({ publica: false, motivo });
  if (evento !== "workflow_dispatch") return recusa(`o evento é "${evento}"; só o botão publica`);
  if (ref !== "refs/heads/main") return recusa(`a branch escolhida é "${ref}"; só a main é publicada`);
  if (confirmacao !== CONFIRMACAO) return recusa(`para confirmar, escreva ${CONFIRMACAO} no campo do botão`);
  const daMain = (execucoes ?? []).filter(
    (e) => e.head_sha === sha && e.event === "push" && e.head_branch === "main" && e.head_repository?.full_name === repositorio,
  );
  if (daMain.length === 0) return recusa("a CI da main ainda não rodou neste commit");
  const ultima = daMain.reduce((a, b) => (b.run_number > a.run_number ? b : a));
  if (ultima.status !== "completed") return recusa("a CI da main ainda está rodando neste commit");
  if (ultima.conclusion !== "success") return recusa(`a CI da main terminou como "${ultima.conclusion}" neste commit`);
  return { publica: true, motivo: "main confirmada, com a CI verde neste commit" };
}

async function principal() {
  const { GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_REF, GITHUB_EVENT_NAME, GH_TOKEN, CONFIRMACAO_DIGITADA } = process.env;
  const url = `${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/actions/workflows/ci.yml/runs?head_sha=${GITHUB_SHA}&per_page=100`;
  const resposta = await fetch(url, { headers: { authorization: `Bearer ${GH_TOKEN}`, accept: "application/vnd.github+json" } });
  if (!resposta.ok) throw new Error(`a API do GitHub respondeu ${resposta.status} ao consultar a CI`);
  const { workflow_runs: execucoes } = await resposta.json();
  const { publica, motivo } = avaliarPublicacao({
    evento: GITHUB_EVENT_NAME, ref: GITHUB_REF, sha: GITHUB_SHA, confirmacao: CONFIRMACAO_DIGITADA, repositorio: GITHUB_REPOSITORY, execucoes,
  });
  console.log(publica ? `Pode publicar: ${motivo}.` : `::error::Publicação recusada: ${motivo}.`);
  if (!publica) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await principal();
