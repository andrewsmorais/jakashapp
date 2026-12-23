import { BackTitle, Card } from "@/components/ui/page";

// Avisos escritos à mão, só com fonte oficial. Ao mudar uma regra, atualize o texto e a data de conferência.
const CONFERIDO_EM = "23/12/2026";

const AVISOS = [
  {
    quando: "A partir de 01/01/2027",
    titulo: "O teto do MEI sobe",
    texto: "O faturamento máximo passa de R$ 81 mil para R$ 110 mil por ano em 2027 e para R$ 140 mil em 2028 (Lei Complementar 238/2026). O MEI também poderá ter até dois empregados.",
    fonte: "Ministério do Empreendedorismo",
  },
  {
    quando: "A partir de 01/01/2027",
    titulo: "Nota e documento em mais vendas",
    texto: "A venda para pessoa física passa a precisar de documento. A declaração anual do MEI (DASN-Simei) pode valer como esse documento (Decreto 13.140/2026 e Resolução CGSN 195/2026). Para empresa, a nota continua obrigatória.",
    fonte: "Receita Federal",
  },
  {
    quando: "Já vale",
    titulo: "Nota de serviço só no padrão nacional",
    texto: "O MEI que presta serviço emite a nota (NFS-e) pelo Emissor Nacional, com a conta gov.br.",
    fonte: "Governo Federal",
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
          <p className="text-xs text-gray-400 mt-2">Fonte: {a.fonte}</p>
        </Card>
      ))}
      <p className="text-xs text-gray-400">Resumo em linguagem simples, que não se atualiza sozinho. Não substitui o texto da lei nem o seu contador.</p>
    </div>
  );
}
