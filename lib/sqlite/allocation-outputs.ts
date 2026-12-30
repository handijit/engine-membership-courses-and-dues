import type { TemplateDefinition } from "@handijitcom/doc-template";
import {
  membershipError,
  OUTPUT_NAMES,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { Run, RunId } from "@handijitcom/domain-cost-allocation";

import type { Allocation } from "./allocation";
import { dayText } from "./board";
import type { Budgets } from "./budget";
import { fileName } from "./file-name";
import type { MembershipWorld } from "./world";

const template = (code: string, source: string): TemplateDefinition => ({
  key: `membership.${code}`,
  name: OUTPUT_NAMES[code] as string,
  kind: "list",
  paper: "A4",
  source: `{{> letterhead}}\n${source}\n{{> footer}}`,
});

const BASIS = template(
  "allocation-basis",
  `{{#each lines as line}}<p>{{line}}</p>{{/each}}
<h2>Dağıtılan giderler</h2>
<table class="hd-table">
<thead><tr><th>Gider</th><th>Dağıtım</th><th class="num">Tutar</th></tr></thead>
<tbody>
{{#each costs as cost}}
<tr><td>{{cost.name}}</td><td>{{cost.key}}</td><td class="num">{{cost.amount}}</td></tr>
{{/each}}
<tr><td><strong>Toplam</strong></td><td></td><td class="num"><strong>{{total}}</strong></td></tr>
</tbody>
</table>
<h2>Paylar</h2>
<table class="hd-table">
<thead><tr><th>{{unitLabel}}</th><th>Ödeyen</th><th>Nasıl hesaplandı</th><th class="num">Pay</th></tr></thead>
<tbody>
{{#each rows as row}}
<tr><td>{{row.unit}}</td><td>{{row.name}}</td><td>{{row.basis}}</td><td class="num">{{row.amount}}</td></tr>
{{/each}}
</tbody>
</table>`
);
const PLAN = template(
  "operating-plan",
  `{{#each lines as line}}<p>{{line}}</p>{{/each}}
<h2>Tahmini gelir ve gider</h2>
<table class="hd-table">
<thead><tr><th>Kalem</th><th>Dağıtım</th><th class="num">Yıllık tutar</th></tr></thead>
<tbody>
{{#each items as item}}
<tr><td>{{item.name}}</td><td>{{item.key}}</td><td class="num">{{item.amount}}</td></tr>
{{/each}}
<tr><td><strong>Dairelerden toplanacak</strong></td><td></td><td class="num"><strong>{{total}}</strong></td></tr>
</tbody>
</table>
<h2>Kat maliklerinin payları</h2>
<table class="hd-table">
<thead><tr><th>{{unitLabel}}</th><th>Malik</th><th class="num">Yıllık pay</th><th class="num">Aylık avans</th><th>İmza</th></tr></thead>
<tbody>
{{#each rows as row}}
<tr><td>{{row.unit}}</td><td>{{row.name}}</td><td class="num">{{row.amount}}</td><td class="num">{{row.monthly}}</td><td></td></tr>
{{/each}}
</tbody>
</table>
<div class="hd-signs"><div><div class="hd-sign__title">Yönetici</div><div class="hd-sign__caption">Ad, soyad, imza</div></div></div>`
);

const lira = (kurus: number): string =>
  `${(kurus / 100).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;

/** The papers of sharing: how a run was worked out, and a year's operating plan. */
const registerAllocationOutputs = (
  { outputs, program, services: { costs } }: MembershipWorld,
  {
    allocation,
    budgets,
  }: { readonly allocation: Allocation; readonly budgets: Budgets }
): void => {
  const upper = (code: string): string =>
    (OUTPUT_NAMES[code] as string).toLocaleUpperCase("tr");
  const need = (id: string): Run => {
    const run = costs.runs.get(id as RunId);
    if (run === null) throw membershipError("NOT_FOUND", "Dağıtım bulunamadı.");
    return run;
  };
  outputs.register({
    code: "allocation-basis",
    fileName: (id) =>
      fileName("allocation-basis", need(id).label, allocation.written(id).on),
    layouts: { A4: BASIS },
    data: (id, company) => {
      const run = need(id);
      const written = allocation.written(id);
      return {
        company,
        document: { title: upper("allocation-basis"), subtitle: run.label },
        lines: [
          `Dağıtım günü: ${dayText(written.on)}.`,
          ...(run.periodFrom === run.periodTo
            ? []
            : [
                `Sayaç okuma dönemi: ${dayText(run.periodFrom)} – ${dayText(run.periodTo)}.`,
              ]),
          ...(run.status === "reversed"
            ? [`GERİ ALINDI: ${written.reason}`]
            : []),
        ],
        unitLabel: program.term("apartment"),
        costs: run.lines.map(({ amount, keyName, label }) => ({
          name: label,
          key: keyName as string,
          amount: lira(amount),
        })),
        total: lira(run.total),
        rows: written.lines.map(({ amount, basis, name, payer }) => ({
          unit: name,
          name: payer ?? "",
          basis,
          amount: lira(amount),
        })),
      };
    },
    // What was handed out stays; a run taken back says so on another paper.
    frozen: (id) => need(id).status,
  });
  outputs.register({
    // The record is the year.
    code: "operating-plan",
    fileName: (year) => fileName("operating-plan", null, year),
    layouts: { A4: PLAN },
    data: (year, company) => {
      const plan = budgets.plan(year);
      const keys = new Map(
        costs.keys
          .list()
          .map(({ id }) => [id as string, allocation.keys.get(id)])
      );
      const keyName = (id: string | null): string =>
        id === null ? "Arsa payına göre" : String(keys.get(id)?.["name"]);
      const isGuessed = plan.items.some(
        ({ amount, key }) =>
          amount !== null && key !== null && keys.get(key)?.["meter"] !== null
      );
      return {
        company,
        document: { title: upper("operating-plan"), subtitle: year },
        lines: [
          `${year} yılında beklenen gider ${lira(plan.expense)}${plan.income === 0 ? "" : `, daireler dışından beklenen gelir ${lira(plan.income)}`}.`,
          ...(plan.decisionNo === ""
            ? []
            : [`Genel kurul karar no: ${plan.decisionNo}.`]),
          ...(isGuessed
            ? [
                "Sayaca göre dağıtılan giderler bu projede arsa payına göre tahmin edilmiştir.",
              ]
            : []),
        ],
        unitLabel: program.term("apartment"),
        items: plan.items
          .filter(({ amount }) => (amount ?? 0) > 0)
          .map(({ amount, key, kind, name }) => ({
            name,
            key: kind === "income" ? "Gelir" : keyName(key),
            amount: `${kind === "income" ? "−" : ""}${lira(amount as number)}`,
          })),
        total: lira(Math.max(0, plan.expense - plan.income)),
        rows: plan.shares.map(({ amount, monthly, name, payer }) => ({
          unit: name,
          name: payer ?? "",
          amount: lira(amount),
          monthly: lira(monthly),
        })),
      };
    },
  });
};

export { lira, registerAllocationOutputs };
