# Migrations aplicadas à mão nos bancos locais

No ambiente local de desenvolvimento, `pnpm db:migrate:deploy` falha com `Invariant violation: migration persistence is not initialized`
(Prisma schema engine). Enquanto isso não for investigado, as migrations novas do Financeiro foram aplicadas por `psql` direto no
container e registradas à mão em `_prisma_migrations`, para o `migrate deploy` de um ambiente que as tenha **não aplicar de novo**:

```sh
docker exec -i plugga-os-postgres-1 psql -U plugga_os -d plugga_os -v ON_ERROR_STOP=1 < apps/api/prisma/migrations/<pasta>/migration.sql
# depois, com SUM = sha256 do migration.sql:
docker exec plugga-os-postgres-1 psql -U plugga_os -d plugga_os -c "insert into _prisma_migrations (id, checksum, migration_name, finished_at, started_at, applied_steps_count) values (gen_random_uuid()::text, '<SUM>', '<pasta>', now(), now(), 1)"
```

O mesmo vale para o banco de testes (`plugga-os-local-test-postgres-test-1`, usuário/banco `plugga_os_test`, porta 55433).

Migrations registradas assim (banco local 55432 e de testes 55433):

| Migration | O que faz |
|---|---|
| `20261221220000_lancamentos_para_notas_com_categoria` | `plugga_security.lancamentos_para_notas` devolve também `categoria` e `liquidado_em` |
| `20261221230000_centro_de_custo_material_com_o_item` | `plugga_security.centro_de_custo_material` devolve também o item, a categoria e o saldo do estoque |
| `20261222000000_devolucao_de_estoque_com_projeto` | o material do projeto passa a ser líquido (uma linha por item, abatida pela devolução ao estoque ligada ao projeto): nova função interna `material_liquido_dos_projetos`, `centro_de_custo_lista` (conta do material) e `centro_de_custo_material` (item, custo médio do item); `centro_de_custo_lancamentos` devolve também o id da nota fiscal viva |
| `20261222010000_lancamentos_para_notas_permissao_uma_vez` | `plugga_security.lancamentos_para_notas` avalia a permissão uma vez por consulta, não por lançamento (de 14,5 s para menos de 0,1 s com 3,6 mil lançamentos); `CREATE OR REPLACE`, sem `DROP` |

**Produção/CI:** não há nada a fazer à mão. O `prisma migrate deploy` aplica essas migrations normalmente, em ordem, porque a produção não as tem
registradas; as duas são transacionais (`BEGIN`/`COMMIT`) e usam `DROP FUNCTION` seguido de `CREATE FUNCTION` sem `CASCADE`.
