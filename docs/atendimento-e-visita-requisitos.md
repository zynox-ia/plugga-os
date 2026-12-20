# CRM — atendimento e visita

Requisitos aprovados para as telas de **Pipelines · Atendimento e visita** no Figma. Os exemplos de nomes, números, datas e valores no design não são dados fixos do produto.

## Objetivo e escopo

Permitir acompanhar um negócio do processo comercial Solar desde o primeiro contato até a vistoria e, quando necessário, a revisão da proposta. O fluxo deve funcionar em desktop e mobile, apresentar os estados e ações desenhados no Figma e usar os dados reais do negócio, sem criar um fluxo paralelo fictício.

As oito telas são: atendimento inicial; qualificação solar; adicionar beneficiária; cotações e proposta; criar OS de visita; checklist da visita; assinaturas da vistoria; e revisão após visita. O quadro e as telas de outras seções do Figma são contexto, salvo onde sua integração for necessária para alcançar essas ações.

## Capacidades e dependências

| Capacidade | Responsabilidade | Depende de |
| --- | --- | --- |
| Atendimento | Concluir o primeiro contato com resultado e evidência | Negócio, atividade e documentos existentes |
| Qualificação | Registrar os dados e contas de energia do projeto | Atendimento, projetos e documentos do lead |
| Beneficiárias | Vincular unidade beneficiária, titular, consumo e fatura | Qualificação |
| Proposta e solicitação de visita | Apresentar a situação da cotação e proposta e iniciar a visita | Qualificação, propostas e cotações |
| Ordem e vistoria | Criar e acompanhar visita, checklist, fotos e assinaturas | Negócio, proposta e ordem de serviço |
| Revisão da proposta | Registrar alteração da vistoria e encaminhar à revisão preservando o histórico | Vistoria e propostas |

## Regras existentes a preservar

- O processo Solar é ativado por pipeline e associa suas etapas aos papéis de atendimento, qualificação, proposta, visita, documentos e validação do kit.
- O atendimento requer lead com nome e contato ou cliente existente vinculado. Concluir a tarefa de atendimento pode avançar o negócio para qualificação na mesma transação.
- A qualificação requer, em um mesmo projeto, tipo de instalação, consumo médio positivo, UC principal e conta de energia disponível. Salvar por uma pessoa com os dados completos pode avançar para proposta.
- As atividades têm versão, resultado e evidências vinculadas a documentos do próprio negócio. Projetos têm controle de concorrência; UCs não podem repetir a principal ou outra beneficiária do mesmo projeto.
- A OS existente exige cliente, possui etapas próprias, restringe operações às permissões da Engenharia e registra laudo com foto e termo assinado. Ela precisa ser ampliada para aceitar visita de lead sem cliente, conforme decidido pelo André.
- A extensão para leads precisa manter a identidade do negócio e a empresa vinculadas à OS; uma OS existente de cliente deve continuar funcionando com as mesmas regras. Usinas, obras, unidades do cliente e solicitações de material não podem assumir que toda OS de lead já tem cliente.

## Requisitos por tela

### Atendimento inicial

- Identificar o negócio e exibir a tarefa de primeiro contato e sua situação e prazo reais.
- Registrar o resultado entre cliente interessado, sem interesse, não atendido e retornar depois; os quatro resultados avançam para Qualificação quando os demais requisitos estão satisfeitos (decisão do André). Permitir vincular evidência ao negócio, respeitando formatos e limites existentes.
- Concluir pela operação de atividades existente; apresentar pendências e erros sem perder os dados digitados. O avanço segue as regras transacionais existentes.

### Qualificação solar

- Informar tipo de instalação (Residencial, Comercial ou Rural, conforme o sistema existente e decisão do André), UC principal e consumo médio; permitir preencher potência, tipo de telhado e área útil.
- Anexar e vincular conta de energia e apresentar beneficiárias existentes. Validar os campos exigidos antes de confirmar.
- Persistir no projeto do próprio lead e refletir o avanço que a API retornar. Evitar criar outro projeto ou sobrescrever alterações concorrentes sem aviso.

### Adicionar beneficiária

- Informar UC e consumo médio obrigatórios; titular e fatura são opcionais (decisão do André). Vincular os dados ao projeto certo e rejeitar UCs duplicadas.
- O modelo atual guarda apenas identificador e código da UC beneficiária; titular, consumo e vínculo da fatura exigem extensão do contrato e da persistência.

### Cotações e proposta

- Exibir cotação selecionada, proposta e situação e prazo com base em registros reais; mostrar ausências e pendências quando algum registro ainda não existir.
- Permitir solicitar visita quando existir uma proposta, mesmo que ainda não tenha sido enviada (decisão do André); não simular seleção, envio ou negociação.

### Criar OS de visita

- Informar responsável técnica, contato, data, horário e local e associar a solicitação ao negócio e ao projeto corretos. A OS pode ser criada para um lead ainda não convertido, sem criar cliente automaticamente (decisão do André).
- Preservar permissões, agendamento, histórico e estados da OS existente quando aplicáveis; não criar cliente automaticamente sem regra de negócio aprovada.
- Quem opera o CRM pode criar a solicitação; a Engenharia executa e conclui a OS (decisão do André).
- Criar a OS avança o negócio para Visita técnica; a saída dessa etapa depende do resultado da vistoria (decisão do André). A criação e o avanço devem ser consistentes entre si.
- Se a Engenharia cancelar a OS, o negócio permanece em Visita e o CRM pode solicitar outra OS para a mesma proposta e projeto; a OS cancelada continua no histórico (decisão do André).

### Checklist e assinaturas

- Registrar estrutura e cobertura, área disponível, padrão de entrada e sombreamento, além das fotos da visita. Exibir o estado verdadeiro de cada item e dos anexos.
- O design apresenta resultado, resumo de checklist e fotos, assinatura da pessoa responsável pela visita e assinatura do representante do lead. As duas assinaturas são opcionais para concluir a vistoria (decisão do André); uma assinatura ausente não deve ser apresentada como coletada.
- Sem alteração de escopo, a conclusão da vistoria avança o negócio para Documentos; com alteração, retorna para Proposta para revisão (decisão do André).

### Revisão após visita

- Registrar alteração e justificativa quando a vistoria mudar o escopo; apresentar a proposta afetada e permitir ir à sua revisão.
- Preservar a proposta anterior e o histórico, abrir a revisão em rascunho e impedir o avanço até a proposta revisada estar pronta (decisão do André).

## Critérios de aceite transversais

- As oito telas e seus estados acessíveis no fluxo correspondem às versões desktop e mobile do Figma e reutilizam os componentes e tokens da Plugga.
- Os dados são carregados e gravados por contratos reais; estados de carregamento, vazio, erro, concorrência e falta de permissão são claros. Cancelar não confirma ações nem descarta dados sem aviso quando houver alterações.
- Uploads são validados no cliente e no servidor, associados ao registro correto e não expõem documentos de outros negócios.
- Não há avanço indevido nem alteração parcial silenciosa em falhas ou operações concorrentes. Auditoria e permissões continuam válidas nas integrações entre Comercial e Engenharia.
- Cada comportamento novo tem testes significativos de contrato, API e interface conforme seu risco; verificar o fluxo com dados sintéticos no ambiente local. Antes de declarar o código pronto, executar `pnpm lint`, `pnpm typecheck`, `pnpm test` e `pnpm build` e conferir o resultado renderizado com revisão visual independente.

\n