import type { MembershipWorld } from "./world";

/** The company's VAT rate, `Pct2`: what a service and a revenue item without a rate of their own take. */
const companyVat = ({ program }: Pick<MembershipWorld, "program">): number =>
  program.face().presets.vatPct2;

export { companyVat };
