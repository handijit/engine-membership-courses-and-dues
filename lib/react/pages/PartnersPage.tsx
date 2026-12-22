import type { ContractState } from "@handijitcom/engine-membership-courses-and-dues";
import { useNavigation } from "@handijitcom/app-kit/react";
import type { ReactElement } from "react";

import { contractStatus } from "../contracts";
import { day, money, name } from "../columns";
import { formFields, numberOf, useEngine } from "../kit";
import { ListScreen, listTab } from "../list";
import type { PartnersTab, Route } from "../routes";

/** Those in force hold the ones that are ending too: they are in force until the day. */
const STATES: Readonly<Record<PartnersTab, readonly ContractState[] | null>> = {
  active: ["active", "ending"],
  ending: ["ending"],
  ended: ["ended", "terminated"],
  all: null,
};

/** Sponsorlar (a building's firms): the contracts by where they stand, the soonest to end first. */
const PartnersPage = ({
  tab = "active",
}: {
  readonly tab?: PartnersTab;
}): ReactElement => {
  const { lower, recordOf, term } = useEngine();
  const navigation = useNavigation<Route>();
  const open = (id: string): void =>
    navigation.navigate({ view: "contract", id });
  const contracts = (id: PartnersTab, label: string, empty: string) => {
    const states = STATES[id];
    return listTab({
      id,
      label,
      empty,
      source: "contracts.contract",
      record: "partner_contract",
      fields: formFields(recordOf("partner_contract")),
      ...(states === null ? {} : { filters: { state: [...states] } }),
      noun: lower("partnerContract"),
      placeholder: `${term("partner")} ya da konu`,
      onOpen: (row) => open(row.id),
      add: { label: `Yeni ${lower("partnerContract")}`, onSaved: open },
      columns: [
        name(term("partner"), "partner"),
        name("Konusu", "subject"),
        day("ends_on", "Bitiş"),
        {
          key: "state",
          label: "Durum",
          render: (row) =>
            contractStatus(
              row["state"] as ContractState,
              numberOf(row, "days_left") ?? 0
            ).label,
        },
        money("amount", "Bedeli"),
      ],
    });
  };
  return (
    <ListScreen
      title={term("partner.plural")}
      activeId={tab}
      routeOf={(id) => ({ view: "contracts", tab: id as PartnersTab })}
      testId="contracts"
      tabs={[
        contracts("active", "Etkin", "Süren sözleşme yok."),
        contracts("ending", "Bitecek", "Bitmek üzere olan sözleşme yok."),
        contracts("ended", "Biten", "Bitmiş sözleşme yok."),
        contracts("all", "Tümü", "Henüz sözleşme eklenmemiş."),
      ]}
    />
  );
};

export { PartnersPage };
