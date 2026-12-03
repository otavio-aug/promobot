# Ofertas

Motor de ofertas de afiliados. Primeira etapa funcional: importação autenticada, histórico contextual, cupom verificado, avaliação persistida e prévias de Telegram, Discord e WhatsApp.

## Estado atual

O sistema já executa um fluxo completo com dados importados: cadastro do anúncio e variante, observações históricas, regras do cupom, registro de uma verificação, avaliação e geração de postagem com imagem, link de afiliado, preço e instruções.

**Esta versão gera rascunhos. Não coleta lojas nem envia mensagens.** As verificações são evidências declaradas por um operador autorizado ou por uma futura integração oficial; a API não realiza checkout. Aprovação de contas e credenciais das lojas continuam necessárias para integrar dados reais.

## Requisitos

- Node.js 24 ou superior, em linha LTS suportada. Validado localmente com Node.js 24.21.0; o alvo planejado de produção é Node.js 26 LTS.
- npm compatível com o lockfile.
- PostgreSQL externo para produção. Para desenvolvimento, PGlite executa PostgreSQL localmente, sem Docker.

## Executar a demonstração

```powershell
npm ci --ignore-scripts
npm run demo
```

A demonstração aplica as migrations em um banco em memória, importa 20 dias de histórico, confirma um cupom fictício e percorre as rotas da API. Mostra os três formatos no terminal. Nenhum acesso às lojas ou envio externo acontece. Produto, foto, link, cupom e preço da demonstração são sintéticos.

## Executar a API local

Na primeira configuração:

```powershell
Copy-Item .env.example .env
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Coloque o token gerado em `ADMIN_TOKEN` no arquivo `.env`. Não use o texto de exemplo.

```powershell
npm run db:migrate
npm run dev
```

Por padrão, o servidor escuta em `127.0.0.1:3000`. O banco persiste em `.local/database`. Execute migrations e servidor em sequência: PGlite é destinado a um único processo local. Não abra dois servidores na mesma pasta de dados.

`npm run build` compila para `dist/`; `npm start` inicia o código compilado. Migrations continuam sendo um passo explícito, anterior ao servidor.

## PostgreSQL externo

Com o Docker Engine ativo:

```powershell
docker compose up -d postgres
```

Defina em `.env`:

```dotenv
DATABASE_URL=postgresql://ofertas:local-development-only@127.0.0.1:5432/ofertas
```

Execute `npm run db:migrate` e depois `npm run dev`. A senha e o Compose incluídos destinam-se somente ao desenvolvimento. Em produção, use credenciais próprias, TLS conforme o provedor, backups e `NODE_ENV=production`. Nesse modo, a ausência de `DATABASE_URL` impede a inicialização.

## API

Todas as rotas, exceto `/health/live`, exigem `Authorization: Bearer <ADMIN_TOKEN>`. Corpos POST usam `Content-Type: application/json`. Dados desconhecidos e campos extras são rejeitados.

| Método | Rota                     | Finalidade                                     |
| ------ | ------------------------ | ---------------------------------------------- |
| GET    | `/health/live`           | Processo ativo                                 |
| GET    | `/health/ready`          | Conexão com o banco                            |
| POST   | `/v1/listings`           | Importar anúncio e variante                    |
| POST   | `/v1/observations`       | Importar preço e contexto                      |
| POST   | `/v1/coupons`            | Importar revisão de regras do cupom            |
| POST   | `/v1/verifications`      | Registrar evidência de desconto                |
| POST   | `/v1/offers/evaluate`    | Avaliar e salvar snapshot, inclusive rejeições |
| GET    | `/v1/offers/:id`         | Consultar snapshot e memória do cálculo        |
| POST   | `/v1/offers/:id/preview` | Gerar postagem para um canal                   |

Contratos de entrada: `src/domain/contracts.ts`. Exemplo completo de dados: `scripts/fixtures.ts`. Demonstração das chamadas: `scripts/demo.ts`.

Avaliação:

```json
{
  "observation_id": "UUID_DA_OBSERVACAO",
  "coupon_id": "ID_DA_REVISAO_DO_CUPOM",
  "verification_id": "UUID_DA_VERIFICACAO"
}
```

Para avaliar preço sem cupom, omita `coupon_id` e `verification_id`.

Prévia:

```json
{ "channel": "telegram" }
```

Os demais valores aceitos são `discord` e `whatsapp`. A resposta inclui `draft_only: true`, texto e payload do formato. Telegram e WhatsApp separam imagem e texto quando a legenda excede 1.024 caracteres. WhatsApp retorna um rascunho sujeito à revisão de templates e formato; não representa autorização para envio fora da janela de atendimento.

Erros relevantes: `400` para entrada inválida, `401` sem token, `404` para registro ausente, `409` para duplicata ou oferta expirada, `422` para relação ausente ou oferta inelegível.

## Invariantes do primeiro marco

- Valores monetários inteiros em centavos, até R$ 10 milhões por componente. Percentuais em pontos-base: `1000` equivale a 10%.
- Uma observação representa uma unidade da variante exata, antes do cupom candidato.
- `additional_tax_cents` contém apenas impostos e taxas ainda não incluídos no preço. `null` significa desconhecido; `0`, ausência confirmada de cobrança adicional.
- Frete ou taxa desconhecidos impedem elegibilidade automática neste piloto.
- Contexto inclui país, CEP, pagamento, aplicativo/site e público. CEP nulo significa que não existe uma cotação específica de endereço; a postagem explicita essa limitação.
- Histórico compara totais antes do cupom candidato, no mesmo contexto e anúncio. A referência não é divulgada como mínima histórica com cupons.
- Referência: mediana das medianas diárias de até 30 dias; dia corrente excluído; dias definidos em UTC. Cada dia tem o mesmo peso.
- Automação exige 14 dias distintos, economia mínima de R$ 10 e redução mínima de 10% contra a referência.
- Observação e evidência devem ter menos de dois minutos. A validade da oferta também respeita a expiração do cupom e da evidência.
- Cupom exige regras completas, anúncio explicitamente elegível e evidência vinculada à observação exata. Evidência com desconto diferente do cálculo é rejeitada na avaliação.
- A primeira versão suporta um cupom de valor fixo ou percentual, com teto. Não simula empilhamento, cashback, moedas, carrinhos com vários produtos, parcelamento ou desconto específico de frete.
- Desconto percentual arredonda meio centavo para cima. Esse comportamento é política do piloto; conectores devem demonstrar compatibilidade com a regra de arredondamento de cada plataforma antes de alimentar publicação automática.
- Cupons distinguem código, ativação no anúncio e desconto automático. Condições de público, aplicativo, pagamento e mínimo acompanham a mensagem.
- Importações são imutáveis nesta versão; IDs repetidos retornam conflito. Revise cupons usando novos IDs. A identidade externa de anúncio/variante/vendedor é única. Edição do catálogo será um fluxo próprio na próxima etapa.
- Ofertas guardam snapshot de produto, observação, cupom, verificação, resultado e versão da política. Consultas futuras preservam o motivo original.
- Prévia de uma oferta expirada é recusada. Uma nova observação exige nova verificação do cupom e nova avaliação.
- URLs aceitas são HTTPS sem credenciais. Esta etapa não busca nem segue URLs recebidas. Um futuro coletor deverá implementar allowlist de destinos e proteção SSRF antes de fazer requisições.
- O token administrativo é uma fronteira de confiança: importação manual pode declarar evidências. Não exponha essas rotas como endpoint público de coleta da comunidade.

## Estrutura

```text
src/
  domain/       Contratos, cálculo puro e renderização
  db/           Schema e abertura do banco
  app.ts        API e persistência do fluxo
  config.ts     Configuração validada
  migrate.ts    Aplicação explícita de migrations
  server.ts     Inicialização e encerramento
scripts/        Demonstração isolada e dados sintéticos
tests/          Regras de negócio e integração HTTP/SQL
drizzle/        Migrations SQL versionadas
```

## Verificação

```powershell
npm run check
npm run demo
npm audit
```

Os testes exercitam regras monetárias, contexto, histórico, escopo e prova do cupom, expiração, formatação, autenticação, chaves estrangeiras, unicidade e snapshots. Integração local usa PostgreSQL via PGlite. A execução em PostgreSQL externo deve ser comprovada no ambiente de produção antes de qualquer publicação real.

Dependências diretas são fixadas e `package-lock.json` deve ser versionado. O override de `esbuild` atualiza a dependência transitiva antiga de `@esbuild-kit/core-utils`, usada pelo Drizzle Kit, para eliminar o aviso GHSA-67mh-4wv8-2f99. Geração de migrations e testes verificam a compatibilidade utilizada aqui.

## Próximas entregas

1. Validar credenciais e contratos reais de Shopee, Mercado Livre e AliExpress; documentar quotas, campos e permissões de cada conta.
2. Implementar o primeiro conector oficial e ingestão com rastreabilidade. Confirmar o cálculo real por variante e contexto.
3. Adicionar revisão editorial e atualização versionada do catálogo.
4. Implementar jobs duráveis com pg-boss, revalidação antes do envio e registro de resultado incerto. Isso entra junto do primeiro trabalho assíncrono real.
5. Integrar publicação Telegram, depois Discord, com aprovação explícita da primeira publicação externa.
6. Medir qualidade de ofertas e cobertura histórica antes de habilitar automação.
7. Integrar WhatsApp após definir formato, elegibilidade, templates e custo.

Nenhum endpoint de envio foi criado antecipadamente. Nenhuma integração de loja foi preenchida com dados fictícios como se fossem respostas reais.
