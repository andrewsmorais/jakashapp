# Esquemas XSD oficiais da NFS-e Nacional (cópia intocada)

Usados só nos testes (`npm run test:nfse`), para conferir a DPS gerada pelo Jakash.

| Pasta | Pacote oficial | SHA-256 do zip |
|---|---|---|
| `producao/` | `nfse-esquemas_xsd-v1-01-20260209.zip` (pasta `Schemas/1.01`) | `e7935cbd9470527c6cc32984c1b2263e614183bf0139ce2733eaaed2de9a8072` |
| `restrita/` | `esquemas_prod_restrita_20261020.zip` (produção restrita = testes) | `25fdcecc651a67a216496ab10d7566631e6ed10f721e37d62c7845dadb0ea267` |

Origem: Portal da NFS-e, Documentação técnica (gov.br/nfse). Copiados em 23/12/2026.
O teste tira o `^` e o `$` dos padrões antes de validar com o `xmllint`: no XML Schema eles não são âncoras,
e o validador os trataria como letras.
