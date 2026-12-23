import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseGazettes, radarParams, isTopic } from "@/lib/radar";
import { findRate, taxExpired, taxLine, type TaxTable } from "@/lib/tributos";
import { buildReminder, certificateNotice, earlyItems } from "@/lib/reminders";

const sp = JSON.parse(readFileSync("public/ibpt/SP.json", "utf8")) as TaxTable;
const lc = findRate(sp, { ctrib_nac: "01.01.01" });
assert.ok(lc && lc.federal > 0 && lc.municipal > 0 && lc.estadual === 0, "serviço pelo item da LC 116");
assert.ok(findRate(sp, { nbs: "1.0101.10.00" }), "serviço pela NBS");
const ncm = findRate(sp, { ncm: "0101.21.00" });
assert.ok(ncm && ncm.estadual > 0, "produto pelo NCM");
assert.equal(findRate(sp, { ncm: "99999999" }), null);
assert.equal(findRate(sp, {}), null);
assert.equal(taxLine(100, { federal: 13.45, estadual: 0, municipal: 3.9 }, "26.2.D").replace(/\u00a0/g, " "),
  "Tributos aproximados: R$ 17,35 (federal R$ 13,45, municipal R$ 3,90). Fonte: IBPT 26.2.D, Lei 12.741/2012.");
assert.equal(taxExpired(sp, sp.ate), false);
assert.equal(taxExpired(sp, "2027-12-31"), true);

assert.ok(isTopic("mei") && !isTopic("toString") && !isTopic(null));
assert.match(radarParams("3550308", "mei", "2025-12-23"), /territory_ids=3550308.*sort_by=descending_date/);
assert.deepEqual(parseGazettes({ gazettes: [
  { date: "2026-12-01", url: "https://x/a.pdf", edition: "10", excerpts: ["o <em>MEI</em>\n  fica"] },
  { date: "2026-12-01", url: "javascript:alert(1)", excerpts: [] },
] }), [{ date: "2026-12-01", url: "https://x/a.pdf", edition: "10", extra: false, excerpts: ["o MEI fica"] }]);
assert.throws(() => parseGazettes({ erro: 1 }));

const today = "2026-12-23";
const cert = earlyItems(today, "2027-01-22T15:00:00Z", false);
assert.equal(cert.length, 1);
assert.equal(buildReminder(cert, 0, today)?.title, "Certificado digital vence em 22/01/2027");
assert.equal(earlyItems(today, "2027-01-20T15:00:00Z", false).length, 0, "só nos dias marcados");
assert.equal(earlyItems("2027-05-01", null, true).length, 1, "declaração anual 30 dias antes");
assert.equal(earlyItems("2027-05-01", null, false).length, 0);
assert.equal(certificateNotice("2027-03-01T12:00:00Z", today), null);
assert.match(certificateNotice("2026-12-01T12:00:00Z", today) ?? "", /venceu/);
console.log("radar-tributos ok");
