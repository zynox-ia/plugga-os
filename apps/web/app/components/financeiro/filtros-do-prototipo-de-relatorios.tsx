"use client";

import { SlidersHorizontal } from "lucide-react";
import { useId, useState } from "react";

import {
  lancamentosDoModelo, obterModelo, periodoDoModelo, rotulosDaGranularidade, rotulosDasBases,
  rotulosDasSituacoes, rotulosDosFiltros, rotulosDosTipos, type Atalho, type Filtros, type Lancamento, type Modelo,
} from "../../lib/prototipo-relatorios";
import { Button, DatePicker, Dialog, SelectField } from "../ui";
import styles from "./prototipo-relatorios.module.css";

const atalhos: { value: Atalho; label: string }[] = [
  { value: "mes", label: "Este mês" }, { value: "anterior", label: "Mês passado" },
  { value: "trimestre", label: "Este trimestre" }, { value: "ano", label: "Este ano" },
  { value: "personalizado", label: "Personalizado" },
];
const opcoes = (valores: Record<string, string>) => Object.entries(valores).map(([value, label]) => ({ value, label }));

export function FiltrosDoPrototipoDeRelatorios({ modelo, iniciais, lancamentos, hoje, aoFechar, aoGerar }: {
  modelo: Modelo; iniciais: Filtros; lancamentos: readonly Lancamento[]; hoje: string;
  aoFechar: () => void; aoGerar: (filtros: Filtros) => void;
}) {
  const formId = useId();
  const [filtros, setFiltros] = useState(iniciais);
  const [atalho, setAtalho] = useState<Atalho>(() => atalhos.find(({ value }) => {
    if (value === "personalizado") return false;
    const periodo = periodoDoModelo(value, hoje);
    return periodo.de === iniciais.de && periodo.ate === iniciais.ate;
  })?.value ?? "personalizado");
  const itens = lancamentosDoModelo(modelo, lancamentos);
  const configuracao = obterModelo(modelo);
  const pagoOuRecebido = modelo !== "abertas" && (!filtros.base || filtros.base === "realizado");

  function atualizar(campo: keyof Filtros, valor?: string) {
    setFiltros((atuais) => {
      const proximos = { ...atuais, [campo]: valor };
      if (campo === "grupo") delete proximos.categoria;
      if (campo === "base") delete proximos.situacao;
      return proximos;
    });
  }

  return <Dialog title={configuracao.nome} description="Filtros do relatório" icon={<SlidersHorizontal />}
    onClose={aoFechar} size="larga" className={styles.dialogo}
    footer={<Button type="submit" form={formId}>Gerar relatório</Button>}>
    <form id={formId} className={styles.formulario} onSubmit={(evento) => {
      evento.preventDefault();
      aoGerar(filtros);
    }}>
      <div className={styles.periodo}>
        <SelectField label="Período" value={atalho} options={atalhos} onChange={(valor) => {
          const novo = atalhos.find(({ value }) => value === valor)?.value ?? "personalizado";
          setAtalho(novo);
          if (novo !== "personalizado") setFiltros((atuais) => ({ ...atuais, ...periodoDoModelo(novo, hoje) }));
        }} />
        <DatePicker label="De" hint="" required value={filtros.de} max={filtros.ate || undefined} onChange={(valor) => {
          setAtalho("personalizado");
          atualizar("de", valor);
        }} />
        <DatePicker label="Até" hint="" required value={filtros.ate} min={filtros.de || undefined} onChange={(valor) => {
          setAtalho("personalizado");
          atualizar("ate", valor);
        }} />
      </div>
      <div className={styles.campos}>
        {(["empresa", ...configuracao.campos] as const).filter((campo) => campo !== "situacao" || !pagoOuRecebido).map((campo) => {
          const comuns = { label: rotulosDosFiltros[campo], onChange: (valor: string) => atualizar(campo, valor === "todos" ? undefined : valor) };
          if (campo === "base") return <SelectField key={campo} {...comuns} value={filtros.base ?? "realizado"} options={opcoes(rotulosDasBases)} />;
          if (campo === "granularidade") return <SelectField key={campo} {...comuns} value={filtros.granularidade ?? "mes"} options={opcoes(rotulosDaGranularidade)} />;
          const todos = { value: "todos", label: campo === "empresa" ? "Todas as empresas" : "Sem filtro" };
          const situacoes = modelo === "abertas"
            ? { aberta: rotulosDasSituacoes.aberta!, vencida: rotulosDasSituacoes.vencida! }
            : rotulosDasSituacoes;
          const valores = campo === "situacao" ? opcoes(situacoes) : campo === "tipo" ? opcoes(rotulosDosTipos)
            : [...new Set(itens
              .filter((item) => campo !== "categoria" || !filtros.grupo || item.grupo === filtros.grupo)
              .flatMap((item) => {
                const valor = item[campo];
                return valor ? [valor] : [];
              }))].sort((a, b) => a.localeCompare(b, "pt-BR")).map((value) => ({ value, label: value }));
          return <SelectField key={campo} {...comuns} value={filtros[campo] ?? "todos"} options={[todos, ...valores]} />;
        })}
      </div>
    </form>
  </Dialog>;
}
