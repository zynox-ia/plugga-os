import { Body, Controller, Get, Header, Inject, Param, ParseUUIDPipe, Patch, Post, Put, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from "@nestjs/common";
import { ThrottlerGuard } from "@nestjs/throttler";
import {
  criarCategoriaFinanceiraSchema,
  criarContaCorrenteSchema,
  editarCategoriaFinanceiraSchema,
  editarContaCorrenteSchema,
  salvarGruposSchema,
  companyKeySchema,
  LIMITE_DO_ARQUIVO_DA_IMPORTACAO,
  type CategoriasImportadas,
  type CompanyKey,
  type ConferenciaDaImportacao,
  type CategoriaEditada,
  type ContaCorrente,
  type CriarCategoriaFinanceira,
  type CriarContaCorrente,
  type EditarCategoriaFinanceira,
  type EditarContaCorrente,
  type GrupoDeCategoria,
  type SalvarGrupos,
} from "@plugga/shared";
import { z } from "zod";

import { RequisicaoInvalida } from "../common/errors/dominio";
import { UmArquivo } from "../common/upload";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { Departamento, Tela } from "../core/auth/acesso.decorator";
import { AcessoGuard } from "../core/auth/acesso.guard";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { CurrentPrincipal } from "../core/auth/current-principal.decorator";
import { OriginCheckGuard } from "../core/auth/origin-check.guard";
import { SessionAuthGuard } from "../core/auth/session-auth.guard";
import { modeloDaPlanilha } from "./planilha-de-categorias";
import { PrismaCadastrosDoFinanceiroRepository } from "./prisma-cadastros-do-financeiro.repository";

const envioDaImportacao = z.object({ empresa: companyKeySchema }).strict();
const conteudoDo = (arquivo: Express.Multer.File | undefined): Buffer => {
  if (!arquivo) throw new RequisicaoInvalida("Escolha a planilha.", [{ campo: "arquivo", problema: "Envie um arquivo XLSX ou CSV." }]);
  return arquivo.buffer;
};

/**
 * O plano de contas e as contas correntes do Plugga OS (PLU-342, S3b). Só a gerência do
 * Financeiro (e a plataforma) grava; a leitura é pelas opções (`GET financeiro/opcoes`).
 * Sem exclusão: `ativa: false` tira dos menus e o lançamento que já usa continua.
 */
@Controller("financeiro")
@UseGuards(SessionAuthGuard, AcessoGuard, OriginCheckGuard, ThrottlerGuard)
@Departamento("financeiro", "gerente")
@Tela("financeiro.pagar", "financeiro.receber", "financeiro.conciliacao", "financeiro.fiscal")
export class CadastrosDoFinanceiroController {
  constructor(@Inject(PrismaCadastrosDoFinanceiroRepository) private readonly cadastros: PrismaCadastrosDoFinanceiroRepository) {}

  @Post("categorias")
  criarCategoria(
    @Body(new ZodValidationPipe(criarCategoriaFinanceiraSchema)) input: CriarCategoriaFinanceira,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<CategoriaEditada> {
    return this.cadastros.criarCategoria(input, principal);
  }

  @Patch("categorias/:id")
  editarCategoria(
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(editarCategoriaFinanceiraSchema)) input: EditarCategoriaFinanceira,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<CategoriaEditada> {
    return this.cadastros.editarCategoria(id, input, principal);
  }

  @Put("grupos")
  salvarGrupos(
    @Body(new ZodValidationPipe(salvarGruposSchema)) input: SalvarGrupos,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<GrupoDeCategoria[]> {
    return this.cadastros.salvarGrupos(input, principal);
  }

  @Get("categorias/importacao/modelo")
  @Header("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
  @Header("Content-Disposition", 'attachment; filename="modelo-de-categorias.xlsx"')
  async modeloDaImportacao(): Promise<StreamableFile> {
    return new StreamableFile(await modeloDaPlanilha());
  }

  @Post("categorias/importacao/conferencia")
  @UseInterceptors(UmArquivo("arquivo", LIMITE_DO_ARQUIVO_DA_IMPORTACAO))
  conferirImportacao(
    @UploadedFile() arquivo: Express.Multer.File | undefined,
    @Body(new ZodValidationPipe(envioDaImportacao)) input: { empresa: CompanyKey },
  ): Promise<ConferenciaDaImportacao> {
    return this.cadastros.conferirImportacao(input.empresa, conteudoDo(arquivo));
  }

  @Post("categorias/importacao")
  @UseInterceptors(UmArquivo("arquivo", LIMITE_DO_ARQUIVO_DA_IMPORTACAO))
  importarCategorias(
    @UploadedFile() arquivo: Express.Multer.File | undefined,
    @Body(new ZodValidationPipe(envioDaImportacao)) input: { empresa: CompanyKey },
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<CategoriasImportadas> {
    return this.cadastros.importarCategorias(input.empresa, conteudoDo(arquivo), principal);
  }

  @Post("contas-correntes")
  criarConta(
    @Body(new ZodValidationPipe(criarContaCorrenteSchema)) input: CriarContaCorrente,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<ContaCorrente> {
    return this.cadastros.criarConta(input, principal);
  }

  @Patch("contas-correntes/:id")
  editarConta(
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(editarContaCorrenteSchema)) input: EditarContaCorrente,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<ContaCorrente> {
    return this.cadastros.editarConta(id, input, principal);
  }
}
