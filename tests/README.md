# Testes

- `npm run test:nfse` — emissão da nota de serviço (NFS-e Nacional) do MEI: DPS conferida nos XSD oficiais dos dois ambientes (`tests/fixtures/nfse-xsd`), assinatura, cancelamento, TLS mútuo contra um servidor local e o fluxo completo (numeração, autorizada, recusada, sem resposta, conferir, cancelar) com banco e Sefin de mentira. Precisa de `openssl` e `xmllint`. Não usa rede de fora nem banco.
- `npm run test:cert` — cofre do certificado A1: leitura do .pfx (formato novo e antigo), recusas (senha, vencido, fora da ICP-Brasil, e-CPF) e criptografia. Precisa do `openssl` instalado. Não usa rede nem banco.
- `npm run test:cnpj` — leitura da consulta de CNPJ e escolha da atividade pelo CNAE. Não usa rede.
- `npm run test:impostos` — calculadora do Simples Nacional (anexos, faixas, Fator R), DAS do MEI e painel de juros. Não usa rede nem banco.
- `npm run test:ios` (= `npx tsx --tsconfig tsconfig.json tests/ios-app.test.ts`) — leitura do JWS da Apple, estado da assinatura -> perfil,
  regras de aceite da compra, planos (Pessoal e Empresarial; `familia` antigo vale como `cpf`), JWT do APNs e da App Store Server API, detecção do app pelo User-Agent e validação do `next` de `/auth/native`.
  Não usa rede nem banco.
- `npm run test:voice` (= `npx tsx --tsconfig tsconfig.json tests/voice-parse.test.ts`) — lançamento por voz: valores (vírgula, ponto, "mil", por extenso), receita x despesa,
  ontem/anteontem/dia da semana, empresa, categoria, vários itens, validação do rascunho da IA. Não usa rede nem banco.
- `npm run test:nota` (= `npx tsx --tsconfig tsconfig.json tests/mei-nota.test.ts`) — ficha da nota fiscal do MEI: CPF/CNPJ (inclusive CNPJ alfanumérico), formatos de CEP, cTribNac, NBS, NCM e CFOP,
  ficha de serviço (NFS-e) e de produto (NF-e), lista de pendências com link para corrigir, texto de "Copiar tudo" e formulários do catálogo. Não usa rede nem banco.
- `npm run test:access` (= `npx tsx --tsconfig tsconfig.json tests/access-grants.test.ts`) — acesso cortesia do Painel do dono: vitalício x mensal, datas no horário de Brasília,
  validação do pedido (e-mail, prazo de no máximo 5 anos), como o acesso entra na regra de assinatura e o e-mail de criar senha (conteúdo escapado). Não usa rede nem banco.
