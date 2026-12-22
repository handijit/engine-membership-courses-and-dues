/** A definition's "in use" field and the filter over it. */
const active = {
  kind: "boolean",
  label: "Kullanımda",
  default: true,
} as const;

const activeFilter = {
  id: "active",
  label: "Kullanımda",
  field: "active",
  kind: "boolean",
} as const;

const WEEKDAYS = Object.freeze([
  { value: "1", label: "Pazartesi" },
  { value: "2", label: "Salı" },
  { value: "3", label: "Çarşamba" },
  { value: "4", label: "Perşembe" },
  { value: "5", label: "Cuma" },
  { value: "6", label: "Cumartesi" },
  { value: "7", label: "Pazar" },
] as const);

export { active, activeFilter, WEEKDAYS };
