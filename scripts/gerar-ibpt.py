"""Gera public/ibpt/<UF>.json a partir do ZIP oficial "TabelaIBPTax" (um CSV por estado).
Uso: python3 scripts/gerar-ibpt.py caminho/TabelaIBPTax_AA.S.X.zip
Fonte dos ZIPs: https://deolhonoimposto.ibpt.org.br (espelho: github.com/luizinhoh2o1/tabelas-ibpt, pasta repositorio-ibpt).
A tabela tem validade (campo "ate"): ao vencer, o app para de mostrar o imposto até gerar a nova."""
import csv, io, json, os, sys, zipfile

SAIDA = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'ibpt')
TIPO = {'0': 'ncm', '1': 'nbs', '2': 'lc'}
iso = lambda d: '-'.join(reversed(d.split('/')))

os.makedirs(SAIDA, exist_ok=True)
with zipfile.ZipFile(sys.argv[1]) as z:
    for nome in sorted(z.namelist()):
        if not nome.lower().endswith('.csv'):
            continue
        uf = nome.split('IBPTax')[1][:2]
        linhas = list(csv.DictReader(io.StringIO(z.read(nome).decode('latin-1')), delimiter=';'))
        grupos = {k: {} for k in TIPO.values()}
        for l in linhas:
            if l['ex'] or l['tipo'] not in TIPO:
                continue
            aliq = (float(l['nacionalfederal']), float(l['estadual']), float(l['municipal']))
            grupos[TIPO[l['tipo']]].setdefault(aliq, []).append(l['codigo'])
        tabela = {'v': linhas[0]['versao'], 'de': iso(linhas[0]['vigenciainicio']), 'ate': iso(linhas[0]['vigenciafim'])}
        for tipo, g in grupos.items():
            tabela[tipo] = [[*aliq, ' '.join(cod)] for aliq, cod in g.items()]
        with open(os.path.join(SAIDA, uf + '.json'), 'w') as f:
            json.dump(tabela, f, separators=(',', ':'))
        print(uf, tabela['v'], tabela['ate'])
