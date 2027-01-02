import type { ContractState } from "@handijitcom/engine-membership-courses-and-dues";
import type { ReactElement } from "react";

import { contractStatus } from "../contracts";
import { count, day, long, money, name, phone } from "../columns";
import {
  formFields,
  numberOf,
  today,
  useEngine,
  useScreenNavigation,
} from "../kit";
import { ListScreen, listTab } from "../list";
import type { PartnersTab } from "../routes";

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
  const { lower, profile, recordOf, term } = useEngine();
  const navigation = useScreenNavigation();
  // A club is paid by its sponsors; a building pays its firms, and nothing is owed to it.
  const isPaidToUs = profile.assembly === "person";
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
      initial: { starts_on: today() },
      fields: formFields(recordOf("partner_contract")),
      ...(states === null ? {} : { filters: { state: [...states] } }),
      placeholder: `${term("partner")} ya da konu`,
      onOpen: (row) => open(row.id),
      add: { label: `Yeni ${lower("partnerContract")}`, onSaved: open },
      columns: [
        long(name(term("partner"), "partner")),
        long(name("Konusu", "subject")),
        money("amount", "Bedeli"),
        ...(isPaidToUs
          ? [money("paid", "Ödenen"), money("owed", "Kalan borç")]
          : []),
        {
          key: "state",
          label: "Durum",
          render: (row) =>
            contractStatus(
              row["state"] as ContractState,
              numberOf(row, "days_left") ?? 0
            ).label,
        },
        day("starts_on", "Başlangıç"),
        day("ends_on", "Bitiş"),
        count("days_left", "Kalan gün"),
        phone(),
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
