import { hash } from '@node-rs/argon2';
import { PrismaClient } from '@prisma/client';
import type { Acesso } from '@plugga/shared';
import { telasPorDepartamento } from '@plugga/shared';

import { argon2Options } from '../src/auth/argon2-options';

const prisma = new PrismaClient();

/** Os dois papéis de plataforma; membro e gerente são por departamento (`user_departamentos`). */
const roleRows = [
  { key: 'admin', name: 'Administração' },
  { key: 'desenvolvedor', name: 'Desenvolvimento' },
] as const;

const integrationRows = [
  { key: 'bitrix', name: 'Bitrix', owner: 'Operações' },
  { key: 'pluggamob-ocpp', name: 'PluggaMob / OCPP', owner: 'PluggaMob' },
  { key: 'pagbank', name: 'PagBank', owner: 'Financeiro' },
  { key: 'whatsapp', name: 'WhatsApp', owner: 'Operações' },
  { key: 'telegram', name: 'Telegram', owner: 'Tecnologia' },
  { key: 'rapidapi', name: 'RapidAPI', owner: 'Tecnologia' },
  { key: 'openrouter', name: 'OpenRouter (modelo de linguagem)', owner: 'Tecnologia' },
] as const;

/** As contas correntes de exemplo do Financeiro: a chave é a empresa e o nome. */
const contasDeExemplo = [
  { companyId: 'plugga', nome: 'Banco A · Plugga (exemplo)', banco: 'Banco A' },
  { companyId: 'plugga', nome: 'Banco B · Plugga (exemplo)', banco: 'Banco B' },
  { companyId: 'waze', nome: 'Banco A · Waze (exemplo)', banco: 'Banco A' },
] as const;

const companyRows = [
  { id: 'plugga', name: 'Plugga' },
  { id: 'waze', name: 'Waze Energia' },
] as const;

/** Whether a seeded identity already exists — decides bootstrap vs. re-seed. */
async function userExists(email: string): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  return user !== null;
}

/**
 * Concede acesso a quem acabou de ser criado. Como o resto do seed, só roda no
 * bootstrap da identidade: reconceder a cada `pnpm db:seed` desfaria uma
 * revogação feita pela tela de Equipe — o mesmo problema silencioso que já
 * guarda `status`. Desenvolvedor leva também a linha `admin`, que é o que a
 * regra do último admin conta (como na gravação da API).
 */
async function grantAccess(userId: string, roleIdByKey: Map<string, string>, acesso: Acesso): Promise<void> {
  const chaves =
    acesso.plataforma === 'desenvolvedor' ? ['desenvolvedor', 'admin'] : acesso.plataforma === 'admin' ? ['admin'] : [];
  await prisma.userPlatformRole.createMany({
    data: chaves.flatMap((key) => {
      const roleId = roleIdByKey.get(key);
      return roleId ? [{ userId, roleId }] : [];
    }),
    skipDuplicates: true,
  });
  await prisma.userDepartamento.createMany({
    data: acesso.departamentos.map(({ departamento, nivel, telas }) => ({ userId, departamento, nivel, telas: telas ?? [...telasPorDepartamento[departamento]] })),
    skipDuplicates: true,
  });
}

const ADMIN: Acesso = { plataforma: 'admin', departamentos: [] };
const DESENVOLVEDOR: Acesso = { plataforma: 'desenvolvedor', departamentos: [] };

function membro(...departamentos: Acesso['departamentos'][number]['departamento'][]): Acesso {
  return { plataforma: null, departamentos: departamentos.map((departamento) => ({ departamento, nivel: 'membro' })) };
}

function gerente(departamento: Acesso['departamentos'][number]['departamento']): Acesso {
  return { plataforma: null, departamentos: [{ departamento, nivel: 'gerente' }] };
}

async function main() {
  const roles = await Promise.all(
    roleRows.map((role) =>
      prisma.role.upsert({
        where: { key: role.key },
        update: { name: role.name },
        create: role,
      }),
    ),
  );
  const roleIdByKey = new Map(roles.map((role) => [role.key, role.id]));

  // Catálogo fixo de empresas: etiqueta dos registros (obras, pedidos, pipelines).
  await Promise.all(
    companyRows.map((company) =>
      prisma.company.upsert({
        where: { id: company.id },
        update: { name: company.name },
        create: company,
      }),
    ),
  );

  // `status` is seeded on creation only. It is an access-revocation control
  // (ADR-0008), not cosmetic state: re-asserting 'active' here would let
  // `pnpm db:seed` silently reactivate a user an admin had deactivated.
  const devUserExisted = await userExists('dev@plugga.local');
  const devUser = await prisma.user.upsert({
    where: { email: 'dev@plugga.local' },
    update: { name: 'Pessoa Desenvolvedora Local' },
    create: {
      email: 'dev@plugga.local',
      name: 'Pessoa Desenvolvedora Local',
      status: 'active',
    },
  });

  if (!devUserExisted) {
    await grantAccess(devUser.id, roleIdByKey, DESENVOLVEDOR);
  }

  // Real self-hosted admin for local login (ADR-0008). Password comes only from
  // the local environment; never hardcoded or committed.
  const adminEmail = (process.env.SEED_ADMIN_EMAIL ?? 'admin@plugga.local').toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;

  // Same rules as the dev user: never re-activate, never re-grant on re-seed.
  const adminUserExisted = await userExists(adminEmail);
  const adminUser = await prisma.user.upsert({
    where: { email: adminEmail },
    update: { name: 'Administração Local' },
    create: { email: adminEmail, name: 'Administração Local', status: 'active' },
  });

  // Admin é papel de plataforma: alcança todos os departamentos por regra, sem linha nenhuma.
  if (!adminUserExisted) {
    await grantAccess(adminUser.id, roleIdByKey, ADMIN);
  }

  if (adminPassword) {
    const passwordHash = await hash(adminPassword, argon2Options);
    await prisma.userCredential.upsert({
      where: { userId: adminUser.id },
      update: { passwordHash },
      create: { userId: adminUser.id, passwordHash },
    });
  } else {
    console.warn(
      'SEED_ADMIN_PASSWORD is not set; admin user created without a login credential.',
    );
  }

  // Equipe de exemplo: um caso de cada papel, para conferir a regra logando em
  // vez de lendo o código — desenvolvedor, gerentes (Energia, Financeiro) e
  // membros (CRM, Financeiro, Suprimentos); o admin é a conta acima.
  //
  // Fica atrás de SEED_SAMPLE_TEAM porque cria contas que fazem login com a
  // MESMA senha local do admin: útil na máquina de quem desenvolve, inaceitável
  // em qualquer ambiente que não seja o seu. Sem a variável, nada é criado.
  if (process.env.SEED_SAMPLE_TEAM === 'true' && adminPassword) {
    const sampleTeam: { email: string; name: string; acesso: Acesso }[] = [
      { email: 'desenvolvimento@plugga.local', name: 'Desenvolvimento (exemplo)', acesso: DESENVOLVEDOR },
      { email: 'gestor.energia@plugga.local', name: 'Gerente de Energia (exemplo)', acesso: gerente('energia-opm') },
      { email: 'gerente.financeiro@plugga.local', name: 'Gerente do Financeiro (exemplo)', acesso: gerente('financeiro') },
      { email: 'financeiro.plugga@plugga.local', name: 'Financeiro (exemplo)', acesso: membro('financeiro') },
      // Membro só do Financeiro para o e2e de Compras (aprova o gerente, paga o membro). Conta
      // própria porque a financeiro.plugga de máquinas antigas pode ter outros departamentos.
      { email: 'financeiro.membro.e2e@plugga.local', name: 'Financeiro · e2e (exemplo)', acesso: membro('financeiro') },
      // Só a tela Contas a receber do Financeiro (PLU-361): o e2e das Notas fiscais confere que sem a tela Fiscal a página não abre e que
      // a API só mostra a ela as notas de entrada.
      { email: 'financeiro.receber.e2e@plugga.local', name: 'Financeiro · só Receber · e2e (exemplo)', acesso: { plataforma: null, departamentos: [{ departamento: 'financeiro', nivel: 'membro', telas: ['financeiro.receber'] }] } },
      // Duas pessoas em Suprimentos, não uma. A segregação de função do
      // POP-COMP-001 §1 exige que quem seleciona a cotação não seja quem aprova
      // nem quem confirma o recebimento — com um comprador só, o caminho
      // externo do POP não fecha sem dispensa do admin a cada pedido.
      { email: 'compras.plugga@plugga.local', name: 'Responsável de Compras (exemplo)', acesso: membro('suprimentos') },
      { email: 'compras2.plugga@plugga.local', name: 'Compras · segunda pessoa (exemplo)', acesso: membro('suprimentos') },
      // Alguém do CRM: o e2e de pipelines precisa de uma pessoa para pôr na equipe.
      { email: 'vendas.crm@plugga.local', name: 'Vendas CRM (exemplo)', acesso: membro('crm', 'engenharia-obras') },
      // Técnico da Engenharia (PLU-345): o e2e das ordens de serviço agenda com a primeira pessoa de /opcoes.
      { email: 'tecnico.campo@plugga.local', name: 'Técnico de campo (exemplo)', acesso: membro('engenharia-obras') },
    ];

    const samplePasswordHash = await hash(adminPassword, argon2Options);
    for (const sample of sampleTeam) {
      if (await userExists(sample.email)) {
        continue;
      }
      const user = await prisma.user.create({
        data: { email: sample.email, name: sample.name, status: 'active' },
      });
      await grantAccess(user.id, roleIdByKey, sample.acesso);
      await prisma.userCredential.create({
        data: { userId: user.id, passwordHash: samplePasswordHash },
      });
    }
  }

  // Cadastros de exemplo de Compras e da Engenharia, para a tela de novo pedido e as
  // de Obras e Usinas não abrirem vazias numa máquina recém-semeada. O fornecedor é
  // cadastro único das duas empresas (PLU-326); a obra ainda tem empresa. São dados
  // sintéticos: nenhum fornecedor real, nenhum CNPJ verdadeiro.
  //
  // Ficam atrás de SEED_SAMPLE_CADASTROS (PLU-365): em ambiente real a equipe cadastra os
  // dela, e o "(exemplo)" não pode aparecer nas listas. A CI e a máquina de quem
  // desenvolve ligam a variável; sem ela, nada é criado.
  if (process.env.SEED_SAMPLE_CADASTROS === 'true') {
  const fornecedoresDeExemplo = [
      { nome: 'Elétrica Norte (exemplo)', categoria: 'material_eletrico' },
      { nome: 'Suprimentos Manaus (exemplo)', categoria: 'escritorio' },
      { nome: 'Materiais de Obra Amazonas (exemplo)', categoria: 'material_de_obra' },
    ] as const;

    for (const fornecedor of fornecedoresDeExemplo) {
      const existente = await prisma.fornecedor.findFirst({
        where: { nome: fornecedor.nome },
        select: { id: true },
      });
      if (!existente) {
        await prisma.fornecedor.create({ data: { ...fornecedor } });
      }
    }

    const obrasDeExemplo = [
      { companyId: 'plugga', nome: 'Subestação Santa Tereza (exemplo)' },
      { companyId: 'waze', nome: 'Usina Jardim Floresta (exemplo)' },
    ] as const;

    for (const obra of obrasDeExemplo) {
      const existente = await prisma.obra.findFirst({
        where: { companyId: obra.companyId, nome: obra.nome },
        select: { id: true },
      });
      if (!existente) {
        await prisma.obra.create({ data: { ...obra } });
      }
    }
  }

  // Financeiro (PLU-336): plano de contas e contas correntes sintéticos de cada empresa,
  // sem saldo inicial. Nunca sobrescreve o que já existe.
  //
  // Fica atrás de SEED_SAMPLE_FINANCEIRO (PLU-365): são categorias e contas "(exemplo)"
  // que a equipe nunca deve ver num ambiente real, onde a gerência do Financeiro cadastra
  // as dela em Configurações. A CI e a máquina de quem desenvolve ligam a variável; sem
  // ela, nada é criado.
  if (process.env.SEED_SAMPLE_FINANCEIRO === 'true') {
    const gruposDoPlano: Record<string, string> = {
      '1.01': 'Receitas de gestão de energia',
      '1.02': 'Receitas de engenharia',
      '2.01': 'Materiais e logística',
      '2.02': 'Locações',
      '2.03': 'Despesas administrativas',
      '2.04': 'Despesas bancárias',
      '2.05': 'Impostos e taxas',
      '2.07': 'Pessoas e reembolsos',
    };
    const categoriasDeExemplo = [
      { codigo: '1.01.01', nome: 'Gestão de energia (exemplo)', tipo: 'receita', natureza: 'receita', empresas: ['plugga'] },
      { codigo: '1.02.01', nome: 'Serviços de engenharia (exemplo)', tipo: 'receita', natureza: 'receita', empresas: ['waze'] },
      { codigo: '2.01.01', nome: 'Materiais e equipamentos (exemplo)', tipo: 'despesa', natureza: 'material', empresas: ['plugga', 'waze'] },
      { codigo: '2.02.01', nome: 'Locação de equipamentos (exemplo)', tipo: 'despesa', natureza: 'locacao', empresas: ['plugga', 'waze'] },
      { codigo: '2.03.01', nome: 'Aluguel e condomínio (exemplo)', tipo: 'despesa', natureza: 'aluguel', empresas: ['plugga', 'waze'] },
      { codigo: '2.03.02', nome: 'Honorários contábeis (exemplo)', tipo: 'despesa', natureza: 'servico', empresas: ['plugga', 'waze'] },
      { codigo: '2.03.04', nome: 'Internet e telefonia (exemplo)', tipo: 'despesa', natureza: 'telecom', empresas: ['plugga', 'waze'] },
      { codigo: '2.04.01', nome: 'Tarifas bancárias (exemplo)', tipo: 'despesa', natureza: 'tarifa', empresas: ['plugga', 'waze'] },
      { codigo: '2.05.01', nome: 'Impostos e taxas (exemplo)', tipo: 'despesa', natureza: 'imposto', empresas: ['plugga', 'waze'] },
      { codigo: '2.07.01', nome: 'Reembolsos à equipe (exemplo)', tipo: 'despesa', natureza: 'pessoal', empresas: ['plugga', 'waze'] },
    ] as const;
    await prisma.categoriaFinanceira.createMany({
      data: categoriasDeExemplo.flatMap(({ empresas, ...categoria }) => empresas.map((companyId) => ({
        ...categoria,
        companyId,
        grupoNome: gruposDoPlano[categoria.codigo.split('.').slice(0, 2).join('.')] ?? 'Outros',
      }))),
      skipDuplicates: true,
    });
    // A chave natural das contas de exemplo é a empresa e o nome (não há índice único que o
    // `skipDuplicates` respeite): cria só a que falta, e rodar o seed de novo não duplica.
    for (const conta of contasDeExemplo) {
      const existe = await prisma.contaCorrente.findFirst({ where: { companyId: conta.companyId, nome: conta.nome }, select: { id: true } });
      if (!existe) await prisma.contaCorrente.create({ data: conta });
    }
  }

  const integrations = await Promise.all(
    integrationRows.map((integration) =>
      prisma.integration.upsert({
        where: { key: integration.key },
        // Refresh catalog metadata only. `mode` is a cutover decision (ADR-0005/
        // 0009) and `status`/`lastSyncAt`/`lastError` are operational state — a
        // re-seed must never silently revert them. Without this, flipping an
        // integration to read_only would be undone by the next `pnpm db:seed`,
        // closing the migrator's gate and looking like an unexplained regression.
        update: {
          name: integration.name,
          owner: integration.owner,
        },
        create: {
          ...integration,
          mode: 'mock',
          status: 'unknown',
        },
      }),
    ),
  );

  const integrationByKey = new Map(
    integrations.map((integration) => [integration.key, integration]),
  );

  await prisma.jobRun.createMany({
    data: [
      {
        id: '00000000-0000-4000-8000-000000000101',
        jobKey: 'inventory.bitrix-sync',
        integrationId: integrationByKey.get('bitrix')?.id,
        scheduledFor: new Date('2026-08-06T12:00:00.000Z'),
        status: 'skipped',
        attempt: 1,
        triggeredBy: 'seed:inventory-only',
        logRef: 'mock://job-runs/inventory-bitrix-sync',
      },
      {
        id: '00000000-0000-4000-8000-000000000103',
        jobKey: 'inventory.whatsapp-health',
        integrationId: integrationByKey.get('whatsapp')?.id,
        scheduledFor: new Date('2026-08-06T12:10:00.000Z'),
        status: 'skipped',
        attempt: 1,
        triggeredBy: 'seed:inventory-only',
        logRef: 'mock://job-runs/inventory-whatsapp-health',
      },
    ],
    skipDuplicates: true,
  });

  // PluggaMob is local/mock in this phase. Bootstrap only an empty domain so a
  // second seed never replaces an opt-out, incident, or settlement decision.
  if (await prisma.evUser.count() === 0) {
    const partner = await prisma.partner.create({
      data: {
        key: 'ev-point',
        name: 'EV Point',
        locations: {
          create: {
            name: 'EV Point 01',
            status: 'active',
            stations: { create: { name: 'Estação principal', connectors: { create: { label: 'C1', status: 'available' } } } },
          },
        },
      },
      include: { locations: { include: { stations: { include: { connectors: true } } } } },
    });
    const user = await prisma.evUser.create({
      data: {
        externalId: 'mock-user-001',
        displayName: 'Usuário EV Local',
        phoneMasked: '(92) 9••••-0101',
        segment: 'r1',
        walletBalance: '48.00',
        segmentHistory: { create: { segment: 'r1' } },
      },
    });
    // Criado logo acima, no mesmo `create`.
    const location = partner.locations[0]!;
    const connector = location.stations[0]?.connectors[0];
    await prisma.evSession.create({
      data: {
        externalId: 'mock-session-001',
        userId: user.id,
        locationId: location.id,
        connectorId: connector?.id,
        tokenRfid: 'MOCK-RFID-001',
        status: 'completed',
        startedAt: new Date('2026-08-06T12:00:00.000Z'),
        endedAt: new Date('2026-08-06T12:45:00.000Z'),
        kwh: '12.500',
        amount: '48.00',
      },
    });
  }

  // Energia & OPM foundation: one sample client + consumer unit so tickets
  // 2-4 have a real UC to attach migrations/cycles to. Guarded so a re-seed
  // never resets an active migration/cycle/audit state.
  if (await prisma.consumerUnit.count() === 0) {
    const client = await prisma.client.upsert({
      where: { id: '00000000-0000-0000-0000-0000000000c1' },
      update: {},
      create: {
        id: '00000000-0000-0000-0000-0000000000c1',
        name: 'Cliente Energia Seed',
        segment: 'opm',
      },
    });
    await prisma.consumerUnit.create({
      data: {
        clientId: client.id,
        code: 'UC-0001',
        distributor: 'Amazonas Energia',
        address: 'Manaus, AM',
      },
    });
  }

  // Cliente com UC para a Engenharia (PLU-347): a Nova usina e a Nova O.S. pedem a
  // UC do cliente, e nenhuma tela cria UC. Sintético, criado só se não existir; o e2e das
  // usinas o encontra pela busca "Cliente com UC". Atrás de SEED_SAMPLE_CADASTROS (PLU-365).
  if (process.env.SEED_SAMPLE_CADASTROS === 'true') {
    const clienteComUc = await prisma.client.upsert({
      where: { id: '00000000-0000-0000-0000-0000000000c2' },
      update: {},
      create: { id: '00000000-0000-0000-0000-0000000000c2', name: 'Cliente com UC (exemplo)', segment: 'opm' },
    });
    if (!(await prisma.consumerUnit.findFirst({ where: { clientId: clienteComUc.id, code: 'UC-E2E-0001' }, select: { id: true } }))) {
      await prisma.consumerUnit.create({
        data: { clientId: clienteComUc.id, code: 'UC-E2E-0001', distributor: 'Amazonas Energia', address: 'Manaus, AM' },
      });
    }
  }
  // Premissas do estudo de eficiência energética (ADR/decisões 2026-08-08).
  // Idempotente como o resto do seed: reexecutar não sobrescreve uma versão já
  // cadastrada, porque estudo antigo aponta para ela e precisa continuar
  // explicável pelo que valia na época.
  await prisma.energyPremiseVersion.upsert({
    where: { versao: '2026-08-08' },
    update: {},
    create: {
      versao: '2026-08-08',
      vigenteDe: new Date('2026-08-08T00:00:00.000Z'),
      bessModelo: 'Huawei LUNA2000-241-2S1',
      bessCapacidadeNominalKwh: 241,
      bessCapacidadeUtilKwh: 241,
      bessPotenciaKw: 108,
      bessEficienciaCiclo: 0.913,
      bessCapexPorUnidade: 550000,
      fvCapexPorKwp: 2500,
      fvProdutividadeKwhPorKwpMes: 130,
      fvPercentualAtendimento: 0.6,
      horizonteAnos: 20,
      tmaAnual: 0.05,
      reajusteTarifarioAnual: 0.04,
      toleranciaUltrapassagem: 0.05,
      alteracaoDemandaMinima: 0.05,
      alteracaoDemandaMaxima: 0.2,
    },
  });

  await prisma.energyPremiseVersion.upsert({
    where: { versao: '2026-08-09-prd-v1' },
    update: {},
    create: {
      versao: '2026-08-09-prd-v1',
      vigenteDe: new Date('2026-08-09T00:00:00.000Z'),
      bessModelo: 'Huawei LUNA2000-241-2S1',
      bessCapacidadeNominalKwh: 241,
      bessCapacidadeUtilKwh: 241,
      bessPotenciaKw: 108,
      bessEficienciaCiclo: 0.913,
      bessCapexPorUnidade: 550000,
      bessDod: 1,
      bessEtaRt: 0.9556,
      bessEtaEle: 0.98,
      bessEtaOp: 0.99,
      diasUteisMes: 21,
      omBessPercentualAno: 0.01,
      fvCapexPorKwp: 2500,
      // Mantidos por compatibilidade com a primeira versão da tabela; o motor
      // PRD usa HSP mensal e PR, não estes dois atalhos.
      fvProdutividadeKwhPorKwpMes: 1,
      fvPercentualAtendimento: 1,
      solarPr: 0.85,
      solarDegradacaoAnual: 0.005,
      omSolarPercentualAno: 0.01,
      hspMensal: [5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5],
      sohAnual: [
        1, 0.971, 0.948, 0.927, 0.907, 0.888, 0.87, 0.852, 0.834, 0.817,
        0.799, 0.783, 0.763, 0.75, 0.734, 0.718, 0.703, 0.688, 0.673, 0.659,
        0.645,
      ],
      horizonteAnos: 20,
      tmaAnual: 0.12,
      reajusteTarifarioAnual: 0.08,
      reajusteOmAnual: 0.03,
      toleranciaUltrapassagem: 0.05,
      alteracaoDemandaMinima: 0.05,
      alteracaoDemandaMaxima: 0.2,
    },
  });

  const tiposDeFaturaAprovados = [
    ['roraima energia|cativo|verde|a', 'Roraima Energia', 'cativo', 'verde', 'A', '01939890', 'Dilkson — relatório Santa Tereza aprovado em 08/08/2026'],
    ['energisa rondonia|mercado_livre|verde|a', 'Energisa Rondonia', 'mercado_livre', 'verde', 'A', '1.208.807.020-04', 'Dilkson — conta ML validada em 08/08/2026'],
    ['energisa rondonia|mercado_livre|azul|a', 'Energisa Rondonia', 'mercado_livre', 'azul', 'A', '9/18697841', 'Dilkson — peak shaving aprovado em 09/08/2026'],
    ['ambar energia am|mercado_livre|verde|a', 'Ambar Energia AM', 'mercado_livre', 'verde', 'A', '000147906', 'Dilkson — aprovado em 09/08/2026'],
  ] as const;

  for (const [key, distributor, regime, modality, groupCode, exampleUc, approvedByText] of tiposDeFaturaAprovados) {
    await prisma.energyInvoiceTypeApproval.upsert({
      where: { key },
      update: {},
      create: {
        key,
        distributor,
        regime,
        modality,
        groupCode,
        exampleUc,
        approvedByText,
        approvedAt: new Date('2026-08-09T00:00:00.000Z'),
      },
    });
  }

}

main()
  .catch((error: unknown) => {
    console.error('Failed to seed local foundation data.', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
