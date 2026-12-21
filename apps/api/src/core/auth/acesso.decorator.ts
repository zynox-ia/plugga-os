import { SetMetadata } from "@nestjs/common";
import type { Reflector } from "@nestjs/core";
import {
  alcancaDepartamento,
  alcancaPlataforma,
  alcancaTela,
  podeNoRecurso,
  type AcaoDeRecurso,
  type Recurso as RecursoId,
  type Tela as TelaId,
  type Acesso,
  type Departamento as DepartamentoId,
  type NivelDeDepartamento,
  type PapelDePlataforma,
} from "@plugga/shared";

/**
 * Declarações de acesso do modelo de 4 papéis (packages/shared/src/acesso.ts).
 * Quem as aplica é o `AcessoGuard`; o inventário de rotas exige que toda rota
 * que as declara passe por ele.
 */
export const DEPARTAMENTO_METADATA = "plugga:departamento";
export const PLATAFORMA_METADATA = "plugga:plataforma";
export const TELA_METADATA = "plugga:tela";
/** Ao menos uma tela, além das exigências de departamento/plataforma. */
export const Tela = (...telas: TelaId[]): MethodDecorator & ClassDecorator => SetMetadata(TELA_METADATA, telas);

export const RECURSO_METADATA = "plugga:recurso";
/** O que a escrita mexe, quando não é o próprio conjunto de telas da rota (que só diz quem vê). */
export const Recurso = (...recursos: RecursoId[]): MethodDecorator & ClassDecorator => SetMetadata(RECURSO_METADATA, recursos);
export const ACAO_METADATA = "plugga:acao";
/** A ação da rota quando o método HTTP e o caminho não a contam ("ver" para um POST que só lê). */
export const Acao = (acao: AcaoDeRecurso | "ver"): MethodDecorator => SetMetadata(ACAO_METADATA, acao);

export interface ExigenciaDeDepartamento {
  departamentos: DepartamentoId[];
  nivel: NivelDeDepartamento;
}

/**
 * Alguém (ou o gerente, com `nivel: "gerente"`) de ao menos um dos departamentos.
 * O nível `membro` abre a leitura para quem só vê; a escrita passa pela ação.
 * Admin e desenvolvedor passam em qualquer um.
 */
export const Departamento = (
  departamentos: DepartamentoId | DepartamentoId[],
  nivel: NivelDeDepartamento = "membro",
): MethodDecorator & ClassDecorator =>
  SetMetadata(DEPARTAMENTO_METADATA, {
    departamentos: Array.isArray(departamentos) ? departamentos : [departamentos],
    nivel,
  } satisfies ExigenciaDeDepartamento);

/** `admin` deixa passar admin e desenvolvedor; `desenvolvedor`, só o desenvolvedor. */
export const Plataforma = (papel: PapelDePlataforma): MethodDecorator & ClassDecorator =>
  SetMetadata(PLATAFORMA_METADATA, papel);

export interface ExigenciaDeAcesso {
  telas?: TelaId[];
  departamento?: ExigenciaDeDepartamento;
  plataforma?: PapelDePlataforma;
  recursos?: RecursoId[];
  acao?: AcaoDeRecurso | "ver";
}

/**
 * Ler é "ver", apagar é "excluir", e um POST que nasce na coleção é "criar". POST num registro que
 * já existe (`/leads/:id/ganho`) e PUT/PATCH são "editar".
 */
export function acaoDoMetodo(metodo: string, caminho: string): AcaoDeRecurso | "ver" {
  if (metodo === "GET" || metodo === "HEAD" || metodo === "OPTIONS") return "ver";
  if (metodo === "DELETE") return "excluir";
  return metodo === "POST" && !caminho.includes(":") ? "criar" : "editar";
}

/** O que a rota exige no modelo novo, olhando o método e depois a classe. */
export function exigenciaDeAcesso(
  reflector: Reflector,
  handler: (...args: never[]) => unknown,
  classe: new (...args: never[]) => unknown,
): ExigenciaDeAcesso {
  const alvos = [handler, classe];
  const departamento = reflector.getAllAndOverride<ExigenciaDeDepartamento | undefined>(
    DEPARTAMENTO_METADATA,
    alvos,
  );
  const plataforma = reflector.getAllAndOverride<PapelDePlataforma | undefined>(PLATAFORMA_METADATA, alvos);
  return {
    telas: reflector.getAllAndOverride<TelaId[] | undefined>(TELA_METADATA, alvos),
    ...(departamento && departamento.departamentos.length > 0 ? { departamento } : {}),
    ...(plataforma ? { plataforma } : {}),
    recursos: reflector.getAllAndOverride<RecursoId[] | undefined>(RECURSO_METADATA, alvos),
    acao: reflector.get<AcaoDeRecurso | "ver" | undefined>(ACAO_METADATA, handler),
  };
}

/**
 * Se o acesso atende a exigência. Sem acesso (principal de serviço, ou montado
 * só com papéis antigos) não atende nada. Com as duas exigências na mesma rota,
 * vale cada uma — a rota é tão fechada quanto a mais estrita.
 */
export function atendeExigencia(acesso: Acesso | undefined, exigencia: ExigenciaDeAcesso): boolean {
  if (!acesso) {
    return false;
  }
  if (exigencia.telas && !exigencia.telas.some((tela) => alcancaTela(acesso, tela))) return false;
  if (exigencia.plataforma && !alcancaPlataforma(acesso, exigencia.plataforma)) {
    return false;
  }
  if (
    exigencia.departamento &&
    !exigencia.departamento.departamentos.some((departamento) =>
      alcancaDepartamento(acesso, departamento, exigencia.departamento?.nivel === "gerente" ? "gerente" : "leitura"),
    )
  ) {
    return false;
  }
  return podeAgir(acesso, exigencia);
}

/** A escrita: em ao menos um dos recursos da rota ou, sem recurso declarado, como membro do departamento. */
function podeAgir(acesso: Acesso, { acao = "ver", recursos, telas, departamento }: ExigenciaDeAcesso): boolean {
  if (acao === "ver") return true;
  const alvos = recursos ?? telas;
  if (alvos) return alvos.some((recurso) => podeNoRecurso(acesso, recurso, acao));
  return !departamento || departamento.departamentos.some((item) => alcancaDepartamento(acesso, item, "membro"));
}
