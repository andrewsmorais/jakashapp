import { BackTitle, Card } from "@/components/ui/page";

// Avisos escritos à mão, só com fonte oficial. Ao mudar uma regra, atualize o texto e a data de conferência.
const CONFERIDO_EM = "23/12/2026";

const AVISOS = [
  {
    quando: "A partir de 01/01/2027",
    titulo: "O teto do MEI sobe",
    texto: "O faturamento máximo passa de R$ 81 mil para R$ 110 mil por ano em 2027 e para R$ 140 mil em 2028 (Lei Complementar 238/2026). O MEI também poderá ter até dois empregados.",
    fonte: "Ministério do Empreendedorismo",
    url: "https://www.gov.br/memp/pt-br/prospera-mei/teto-do-mei",
  },
  {
    quando: "A partir de 01/01/2027",
    titulo: "Nota fiscal em mais vendas",
    texto: "A regra nova manda o MEI emitir documento fiscal nas vendas de mercadorias e nos serviços que fizer. Hoje, para cliente pessoa física, em geral só quando o cliente pede. Confira com seu contador como fica no seu caso.",
    fonte: "Receita Federal",
    url: "https://www.gov.br/receitafederal/pt-br/assuntos/noticias/2026/agosto/cgsn-atualiza-regras-do-simples-nacional-para-adequacao-a-reforma-tributaria-do-consumo",
  },
  {
    quando: "Já vale",
    titulo: "Nota de serviço só no padrão nacional",
    texto: "O MEI que presta serviço emite a nota (NFS-e) pelo Emissor Nacional, com a conta gov.br.",
    fonte: "Governo Federal",
    url: "https://www.gov.br/mdic/pt-br/assuntos/noticias/2023/setembro/portal-nacional-centraliza-emissao-de-nota-fiscal-de-servicos-para-mei",
  },
];

export default function NovidadesPage() {
  return (
    <div className="max-w-3xl mx-auto space-y-4 pb-20">
      <BackTitle title="Novidades da lei" subtitle={`O que muda para o MEI. Conferido em ${CONFERIDO_EM}.`} href="/mei" />
      {AVISOS.map((a) => (
        <Card key={a.titulo}>
          <p className="text-xs font-bold text-brand-dark dark:text-brand-soft">{a.quando}</p>
          <h2 className="font-extrabold text-lg mt-1">{a.titulo}</h2>
          <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">{a.texto}</p>
          <a href={a.url} target="_blank" rel="noopener noreferrer" className="inline-block text-xs font-bold underline text-gray-500 mt-2">Fonte: {a.fonte}</a>
        </Card>
      ))}
      <p className="text-xs text-gray-400">Resumo em linguagem simples, que não se atualiza sozinho. Não substitui o texto da lei nem o seu contador.</p>
    </div>
  );
}
