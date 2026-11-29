/**
 * Os textos fixos da folha da proposta (protótipo, PLU-315): quem somos e os termos e condições. São textos de
 * partida, inventados para mostrar o desenho; a equipe troca pelos oficiais da empresa (na plataforma real, vêm da
 * configuração, como os termos padrão da proposta de hoje).
 */
export const QUEM_SOMOS = {
  texto: "projeta, instala e acompanha sistemas de energia solar para residências, comércios, indústrias e propriedades rurais da região Norte. Da visita técnica ao monitoramento da geração, cuida de cada etapa para o sistema entregar a economia prometida.",
  missao: "Tornar a energia solar acessível, segura e confiável para quem produz e consome na Amazônia.",
  visao: "Ser a referência regional em geração própria de energia, com projetos que se pagam e duram.",
  valores: ["Transparência nos números", "Segurança em cada instalação", "Compromisso com o prazo", "Cuidado com o cliente depois da entrega"],
} as const;

export const TERMOS_E_CONDICOES: readonly { titulo: string; texto: string }[] = [
  { titulo: "Validade", texto: "Esta proposta vale até a data indicada na capa. Depois dela, preços, prazos e condições podem ser revistos." },
  { titulo: "Estimativas", texto: "A geração, a economia e os indicadores de retorno são estimativas calculadas com a irradiação da cidade, as perdas do sistema, a tarifa e as regras da Lei 14.300 vigentes na data da proposta. Mudanças na tarifa ou na regra alteram o resultado." },
  { titulo: "Visita técnica", texto: "O projeto final depende da visita técnica ao local. Se a estrutura do telhado ou o padrão de entrada pedirem adequações, o valor e o prazo podem mudar, com aviso prévio e novo aceite." },
  { titulo: "Pagamento e financiamento", texto: "As condições a prazo e o financiamento dependem de aprovação de crédito. A entrega do kit começa após a confirmação da entrada ou da aprovação do financiamento." },
  { titulo: "Prazo de entrega e instalação", texto: "O prazo é combinado após a visita técnica e a confirmação do pagamento, conforme a disponibilidade dos equipamentos no fornecedor." },
  { titulo: "Garantias", texto: "Módulos e inversores têm a garantia dos fabricantes. A instalação tem garantia de serviço pelo prazo informado no contrato." },
  { titulo: "Desistência", texto: "Desistência depois da visita técnica pode gerar cobrança proporcional aos custos já incorridos, conforme o termo de compromisso assinado." },
];
