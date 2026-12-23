import assert from "node:assert/strict";
import { activityFromCnae, parseCnpj } from "@/lib/cnpj";

assert.equal(activityFromCnae(4781400), "comercio");
assert.equal(activityFromCnae(1412601), "industria");
assert.equal(activityFromCnae(9602501), "servicos");
assert.equal(activityFromCnae(4321500), "servicos"); // obras pagam ISS
assert.equal(activityFromCnae(600001), "industria"); // código sem o zero à esquerda
assert.equal(activityFromCnae(null), "servicos");

const d = parseCnpj({ razao_social: "FULANO DE TAL 123", nome_fantasia: "", cnae_fiscal: 9602501, data_inicio_atividade: "2024-03-05", municipio: "TAUBATE", uf: "sp", cep: "12000-000", descricao_tipo_de_logradouro: "RUA", logradouro: "A", numero: "10", bairro: "CENTRO", opcao_pelo_mei: true, qsa: [{ nome: "x" }], email: "a@b.com" });
assert.ok(d);
assert.equal(d.business_name, "FULANO DE TAL 123");
assert.equal(d.business_uf, "SP");
assert.equal(d.business_cep, "12000000");
assert.equal(d.business_address, "RUA A, 10, CENTRO");
assert.equal(d.isMei, true);
assert.ok(!("qsa" in d) && !("email" in d));
assert.equal(parseCnpj({}), null);
assert.equal(parseCnpj(null), null);
assert.equal(parseCnpj({ razao_social: "X", data_inicio_atividade: "ontem" })?.mei_opened_on, "");
console.log("cnpj: ok");
