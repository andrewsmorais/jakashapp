"use client";

import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { BackTitle, Card, btnCls } from "@/components/ui/page";

// Guia escrito à mão, sem IA e sem link para fora. Ao mudar uma regra, atualize o texto, a fonte e a data.
const CONFERIDO_EM = "23/12/2026";

const TEMAS: { pergunta: string; respostas: string[]; fonte: string }[] = [
  {
    pergunta: "O que é MEI e o que é Simples Nacional?",
    respostas: [
      "MEI é o empresário sozinho e pequeno: fatura até R$ 81 mil em 2026, não tem sócio e paga um boleto fixo por mês.",
      "Simples Nacional é o jeito simplificado de pagar imposto das micro e pequenas empresas (até R$ 4,8 milhões por ano). O imposto é uma porcentagem do que se vende. O MEI é uma parte menor dele.",
    ],
    fonte: "Receita Federal, Perguntas e Respostas MEI e Simei",
  },
  {
    pergunta: "Sou manicure. Preciso emitir nota fiscal?",
    respostas: [
      "Se você é MEI e atendeu uma empresa (por exemplo, um evento contratado por um CNPJ): sim.",
      "Se atendeu uma cliente pessoa física, até 31/12/2026: não é obrigada.",
      "A partir de 2027 o atendimento a pessoa física também precisa ficar documentado, e a declaração anual do MEI (DASN-Simei) pode valer como esse documento.",
    ],
    fonte: "Receita Federal; Decreto 13.140/2026 e Resolução CGSN 195/2026",
  },
  {
    pergunta: "Nota de serviço e nota de produto são iguais?",
    respostas: [
      "Não. Serviço usa a NFS-e, no padrão nacional. Produto usa a NF-e ou a NFC-e, com regras de cada estado.",
      "No Jakash, a Ficha da nota junta os dados dos dois tipos.",
    ],
    fonte: "Portal da NFS-e e Secretarias da Fazenda",
  },
  {
    pergunta: "O que é o DAS?",
    respostas: [
      "É o boleto mensal do MEI, que vence dia 20. Ele paga o INSS e, conforme a atividade, R$ 1 de ICMS e R$ 5 de ISS.",
      "Precisa pagar mesmo no mês em que não vendeu nada.",
    ],
    fonte: "Receita Federal, Perguntas e Respostas MEI e Simei",
  },
  {
    pergunta: "Que papéis o MEI precisa entregar?",
    respostas: [
      "Todo mês: anotar as receitas no relatório mensal e guardar as notas de compra e venda. Só se mostra quando o Fisco pede.",
      "Todo ano: a declaração anual (DASN-Simei), até 31 de maio, mesmo que não tenha faturado.",
    ],
    fonte: "Receita Federal, Perguntas e Respostas MEI e Simei",
  },
  {
    pergunta: "E se eu passar do limite do MEI?",
    respostas: [
      "Passou até 20%: continua MEI até o fim do ano, paga a diferença e sai no ano seguinte.",
      "Passou mais de 20%: a saída vale desde janeiro do mesmo ano, e o imposto é recalculado para trás.",
      "Nos dois casos é preciso comunicar até o fim do mês seguinte. No ano em que abriu, o limite é proporcional aos meses.",
    ],
    fonte: "Receita Federal, Perguntas e Respostas MEI e Simei",
  },
  {
    pergunta: "O que muda com a reforma tributária?",
    respostas: [
      "Em 2027 começam dois impostos novos: CBS (federal) e IBS (estados e cidades). A troca vai até 2033, quando ICMS e ISS acabam.",
      "MEI: continua pagando um valor fixo no DAS. O teto sobe para R$ 110 mil em 2027 e R$ 140 mil em 2028.",
      "Simples Nacional: ninguém é obrigado a sair. A empresa pode pagar CBS e IBS dentro do boleto único ou por fora (Simples híbrido). Vale fazer a conta com o contador.",
    ],
    fonte: "Governo Federal (Secom) e Lei Complementar 238/2026",
  },
  {
    pergunta: "Posso contratar alguém sendo MEI?",
    respostas: [
      "Em 2026, um empregado, com salário mínimo ou o piso da categoria. A partir de 2027, até dois.",
    ],
    fonte: "Lei Complementar 238/2026",
  },
  {
    pergunta: "Para que serve o certificado digital?",
    respostas: [
      "É a assinatura da sua empresa no computador (e-CNPJ). O tipo A1 é um arquivo com senha, comprado de uma certificadora, e vale por um ano.",
      "Ele permite que um sistema assine a nota por você. Nunca mande o arquivo ou a senha por mensagem.",
    ],
    fonte: "ICP-Brasil",
  },
  {
    pergunta: "O que é nanoempreendedor?",
    respostas: [
      "Figura nova para 2027: quem fatura até R$ 55 mil por ano como pessoa física fica sem CBS e IBS, sem precisar de CNPJ.",
      "Ele não substitui o MEI: não dá CNPJ nem os benefícios do INSS do MEI.",
    ],
    fonte: "Governo Federal (Secom)",
  },
];

export default function AprendaPage() {
  return (
    <div className="max-w-3xl mx-auto space-y-3 pb-20">
      <BackTitle title="Aprenda" subtitle="As dúvidas mais comuns, em linguagem simples." href="/mei" />
      {TEMAS.map((t) => (
        <Card key={t.pergunta} className="!py-4">
          <details className="group">
            <summary className="flex items-center justify-between gap-3 cursor-pointer list-none font-extrabold [&::-webkit-details-marker]:hidden">
              {t.pergunta}
              <ChevronDown size={18} className="shrink-0 transition-transform group-open:rotate-180" />
            </summary>
            <div className="mt-3 space-y-2 text-sm text-gray-600 dark:text-gray-300">
              {t.respostas.map((r) => <p key={r}>{r}</p>)}
              <p className="text-xs text-gray-400">Fonte: {t.fonte}.</p>
            </div>
          </details>
        </Card>
      ))}
      <Link href="/mei/diagnostico" className={btnCls + " w-full"}>Fazer meu diagnóstico</Link>
      <p className="text-xs text-gray-400">Conferido em {CONFERIDO_EM}. Não se atualiza sozinho e não substitui o contador.</p>
    </div>
  );
}
