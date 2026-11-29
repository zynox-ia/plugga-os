import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { criarResolvedorDeIds } from "../app/lib/relatorios-ids.ts";

const CONTA = "6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f";
const OUTRA = "7a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const desconhecido = () => false;

function atrasada<T>() {
  let resolve!: (valor: T) => void;
  const promessa = new Promise<T>((ok) => { resolve = ok; });
  return { promessa, resolve };
}

function montar(buscar: (ids: readonly string[]) => Promise<string[] | null>) {
  const lidos: string[][] = [];
  let mudancas = 0;
  const resolvedor = criarResolvedorDeIds<string[]>(buscar, (lido) => lidos.push(lido), () => { mudancas += 1; });
  return { resolvedor, lidos, mudancas: () => mudancas };
}

describe("os ids salvos do relatório: o Gerar só abre depois de lidos (PLU-360)", () => {
  it("enquanto a resposta não chega, o id está em leitura; ao chegar, está resolvido e o item é guardado", async () => {
    const resposta = atrasada<string[] | null>();
    const { resolvedor, lidos, mudancas } = montar(() => resposta.promessa);
    // Antes do pedido (entre a troca dos filtros e o efeito): já espera, para o Gerar não abrir nesse instante.
    assert.deepEqual(resolvedor.situacao([CONTA], desconhecido), { lendo: true, falhou: false });
    const pedido = resolvedor.resolver([CONTA], desconhecido);
    assert.deepEqual(resolvedor.situacao([CONTA], desconhecido), { lendo: true, falhou: false });
    assert.equal(mudancas(), 1);
    resposta.resolve([CONTA]);
    await pedido;
    assert.deepEqual(resolvedor.situacao([CONTA], desconhecido), { lendo: false, falhou: false });
    assert.deepEqual(lidos, [[CONTA]]);
  });

  it("a resposta de erro (503) deixa o id com falha e não guarda nada; tentar de novo pede só o que falhou e libera quando responde", async () => {
    let chamadas = 0;
    const pedidos: (readonly string[])[] = [];
    const { resolvedor, lidos } = montar(async (ids) => { pedidos.push(ids); chamadas += 1; return chamadas === 1 ? null : [...ids]; });
    await resolvedor.resolver([CONTA, OUTRA], desconhecido);
    assert.deepEqual(resolvedor.situacao([CONTA, OUTRA], desconhecido), { lendo: false, falhou: true });
    assert.deepEqual(lidos, []);
    // O efeito do modal não repete sozinho: o mesmo pedido automático não faz nada com id que falhou.
    await resolvedor.resolver([CONTA, OUTRA], desconhecido);
    assert.equal(chamadas, 1);
    await resolvedor.resolver([CONTA, OUTRA], desconhecido, true);
    assert.equal(chamadas, 2);
    assert.deepEqual(pedidos[1], [CONTA, OUTRA]);
    assert.deepEqual(resolvedor.situacao([CONTA, OUTRA], desconhecido), { lendo: false, falhou: false });
    assert.deepEqual(lidos, [[CONTA, OUTRA]]);
  });

  it("falha de rede (a leitura lança) vale como erro", async () => {
    const { resolvedor } = montar(() => Promise.reject(new Error("rede")));
    await resolvedor.resolver([CONTA], desconhecido);
    assert.deepEqual(resolvedor.situacao([CONTA], desconhecido), { lendo: false, falhou: true });
  });

  it("não pede de novo o que já está em leitura nem o que já foi lido, nem o que a tela já conhece", async () => {
    const resposta = atrasada<string[] | null>();
    let chamadas = 0;
    const { resolvedor } = montar(() => { chamadas += 1; return resposta.promessa; });
    const primeiro = resolvedor.resolver([CONTA], desconhecido);
    await resolvedor.resolver([CONTA], desconhecido);
    assert.equal(chamadas, 1);
    resposta.resolve([]);
    await primeiro;
    await resolvedor.resolver([CONTA], desconhecido);
    assert.equal(chamadas, 1);
    await resolvedor.resolver([OUTRA], (id) => id === OUTRA);
    assert.equal(chamadas, 1);
    assert.deepEqual(resolvedor.situacao([OUTRA], (id) => id === OUTRA), { lendo: false, falhou: false });
  });

  it("um id que o servidor não devolve (apagado ou fora do acesso) não trava o Gerar: a resposta ok o resolve", async () => {
    const { resolvedor } = montar(async () => []);
    await resolvedor.resolver([CONTA], desconhecido);
    assert.deepEqual(resolvedor.situacao([CONTA], desconhecido), { lendo: false, falhou: false });
  });

  it("uma leitura em curso e outra com falha: aparecem as duas; lista vazia não espera nada", async () => {
    const resposta = atrasada<string[] | null>();
    let chamadas = 0;
    const { resolvedor } = montar(() => { chamadas += 1; return chamadas === 1 ? Promise.resolve(null) : resposta.promessa; });
    await resolvedor.resolver([CONTA], desconhecido);
    const emCurso = resolvedor.resolver([OUTRA], desconhecido);
    assert.deepEqual(resolvedor.situacao([CONTA, OUTRA], desconhecido), { lendo: true, falhou: true });
    assert.deepEqual(resolvedor.situacao([], desconhecido), { lendo: false, falhou: false });
    resposta.resolve([OUTRA]);
    await emCurso;
  });
});
