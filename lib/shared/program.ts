import { checkProfile, localizeTexts } from "@handijitcom/engine-kit";
import type {
  ChannelAccess,
  FieldMap,
  RecordDefinition,
  TermWords,
  TextRef,
} from "@handijitcom/engine-kit";

import { BAR_FIGURES, DEFAULT_BAR } from "./bar";
import type { BarFigureId } from "./bar";
import { CERTIFICATE_KINDS } from "./assessment";
import { MEMBERSHIP_CHANNELS } from "./channels";
import type { CertificateKind } from "./assessment";
import type { QuorumBasis } from "./rules/assembly";
import { VALUE_LISTS } from "./lists";
import { LOG_KINDS } from "./logbook";
import type { LogKind } from "./logbook";
import { BASE_MODULES, MODULE_LIST, MODULE_NEEDS } from "./modules";
import { ENGINE_PRESETS, mergePresets } from "./presets";
import type { FullPresets, Presets } from "./presets";
import { ALL_RECORDS } from "./records";
import { hasFlats } from "./flats";
import { serviceRecord } from "./records/catalog";
import type { ServiceOffer } from "./records/catalog";
import { enrollmentRecord } from "./records/enrollment";
import { CONTACT, contactRecord, ROLES } from "./records/party";
import type { PersonRole } from "./records/party";
import { UNIT_KINDS, unitRecord } from "./records/units";
import type { UnitKind } from "./records/units";
import { ENGINE_TERMS } from "./terms";

/** The sidebar's items the engine has, Bugün first and Raporlar last. */
const MENU_ITEMS = Object.freeze([
  "today",
  "people",
  "enrollments",
  "leads",
  "units",
  "schedule",
  "attendance",
  "groups",
  "flow",
  "logbook",
  "assessment",
  "exams",
  "gate",
  "visitors",
  "matches",
  "meetings",
  "requests",
  "contracts",
  "equipment",
  "dues",
  "cash",
  "services",
  "staff",
  "reports",
] as const);

type MenuItemId = (typeof MENU_ITEMS)[number];

/** The items that are a module's: a program without the module has no such item. */
const MENU_MODULES: Partial<Readonly<Record<MenuItemId, string>>> =
  Object.freeze({
    leads: "leads",
    schedule: "schedule",
    attendance: "attendance",
    groups: "program",
    flow: "handover",
    logbook: "logbook",
    assessment: "assessment",
    exams: "exams",
    gate: "gate",
    visitors: "gate",
    matches: "match",
    meetings: "board",
    requests: "facility",
    contracts: "contracts",
    equipment: "equipment",
  });

const isInMenu = (item: MenuItemId, modules: readonly string[]): boolean => {
  const module = MENU_MODULES[item];
  return module === undefined || modules.includes(module);
};

/** What a kind of business says over the program: a course, a crammer, a study centre. */
type SetupKind = {
  /** Kept in the setting `setup.kind`; never changes. */
  readonly value: string;
  readonly label: string;
  /** One line under the choice at the first start. */
  readonly description?: string;
  readonly menu?: readonly MenuItemId[];
  readonly modules?: readonly string[];
  readonly terms?: TermWords;
  readonly presets?: Presets;
  /** The columns of its day log; default the program's. */
  readonly logKinds?: readonly LogKind[];
  /** Whose assembly meets; default the program's. */
  readonly assembly?: QuorumBasis;
  /** The page the program opens on. Default the menu's first. */
  readonly start?: MenuItemId;
  /** The figures under its pages; default the program's. */
  readonly bar?: readonly BarFigureId[];
};

/** What a program's sector file says (engine document section 8). */
type MembershipProgramSpec = {
  /** The program's id at Han Dijit; it names its licence, backups and update feed. */
  readonly id: string;
  /** The name people see, ASCII. */
  readonly name: string;
  /** The logo's pictogram (`@handijitcom/program-identity`). */
  readonly glyph: string;
  /** The roles a person may have; a new card has the one named as the program's person is, else the first. */
  readonly roles?: readonly PersonRole[];
  /** How the ready texts name whom they are written to (`{öğrenci}`). Default `kişi`. */
  readonly personMark?: string;
  /** The sector's own fields of a person (allergies, the school, the licence no). */
  readonly personFields?: FieldMap;
  /** The kinds of place it has, the first a new one's. */
  readonly unitKinds?: readonly UnitKind[];
  /** The sidebar, in order; default every item its modules have. */
  readonly menu?: readonly MenuItemId[];
  /** The figures under every page, in order; one whose page a kind of business has not is left out. */
  readonly bar?: readonly BarFigureId[];
  /** The program's modules; default every module of the engine. */
  readonly modules?: readonly string[];
  /** What it sells: the kinds of service and what a new one comes with; default every kind. */
  readonly offer?: ServiceOffer;
  /** The sector's words over the engine's. */
  readonly terms?: TermWords;
  readonly presets?: Presets;
  /** The VAT rate Firma comes with, `Pct2` (YASAL.md). Default 20%. */
  readonly vatPct2?: number;
  /** The columns of its day log (meals, sleep, homework); default the engine's. */
  readonly logKinds?: readonly LogKind[];
  /** Whose general assembly meets: a building's owners (`share`) or a club's members (`person`, the default). */
  readonly assembly?: QuorumBasis;
  /** The certificates it gives, by their values; default every one the engine has. */
  readonly certificateKinds?: readonly string[];
  /**
   * The sector's own operations with their access: the page may call these, and the writes are
   * refused while the license is not valid.
   */
  readonly channels?: Readonly<Record<string, ChannelAccess>>;
  /** The names of the sector's own outputs, by code. */
  readonly outputNames?: Readonly<Record<string, string>>;
  /**
   * The sector keeps who allowed what and when as records of its own, so the card has no plain
   * "Fotoğraf izni var".
   */
  readonly hasConsentRecords?: true;
  /** The choice of the first start, made once (ORTAK section 8); none: the program is one kind. */
  readonly setup?: {
    readonly label: string;
    readonly kinds: readonly SetupKind[];
  };
};

/** A program as one kind of business sees it. */
type ProgramFace = {
  readonly menu: readonly MenuItemId[];
  readonly bar: readonly BarFigureId[];
  readonly modules: readonly string[];
  readonly start: MenuItemId;
  readonly terms: TermWords;
  readonly presets: FullPresets;
  readonly logKinds: readonly LogKind[];
  readonly assembly: QuorumBasis;
  /** The certificates it gives; none: no button, tab or report of them. */
  readonly certificateKinds: readonly CertificateKind[];
  /** Every record with the program's own fields and kinds. */
  readonly records: readonly RecordDefinition[];
  readonly isModuleOn: (module: string) => boolean;
  /**
   * Whether it counts lessons or entries: it takes a roll or has a door. Only then can somebody
   * have rights left or an enrolment stand still.
   */
  readonly hasRights: boolean;
  /**
   * Whether a person carries a card: people are marked at a desk, by a roll or at the door. Where nobody
   * is, nothing prints one.
   */
  readonly hasCards: boolean;
  /** The role of whom the kind of business calls its person: a club's "Sporcu", a gym's "Üye". */
  readonly mainRole: PersonRole;
  /** A word of the program; the key itself when it has none. */
  readonly term: (key: string) => string;
  /** The same for the screens: undefined when the program has none. */
  readonly lookup: (key: string) => string | undefined;
  /** A text of a definition as the user reads it: a term said in the program's words. */
  readonly text: (ref: TextRef) => string;
};

/** A program on the engine: the one object its three processes read. */
type MembershipProgramDefinition = ProgramFace & {
  readonly id: string;
  readonly name: string;
  readonly glyph: string;
  readonly roles: readonly PersonRole[];
  readonly personMark: string;
  readonly vatPct2: number;
  readonly offer: ServiceOffer;
  readonly setup: MembershipProgramSpec["setup"] | null;
  readonly channels: Readonly<Record<string, ChannelAccess>>;
  readonly outputNames: Readonly<Record<string, string>>;
  /** The program of a kind chosen at the first start; before that, and without a choice, itself. */
  readonly forKind: (kind: string | null) => ProgramFace;
};

const OWNER = "defineMembershipProgram";
/** What a day's refund and charge are where the day log keeps the meals. */
const MEAL_TERMS: TermWords = Object.freeze({
  dayRefund: "Yemek iadesi",
  dayCharge: "Yarım gün",
});
/** 20%, `Pct2`: what is in neither list of the decree. */
const GENERAL_VAT = 2_000;

/** Builds a program from its sector's definition; a mistake in it is a `TypeError` at start. */
const defineMembershipProgram = (
  spec: MembershipProgramSpec
): MembershipProgramDefinition => {
  const {
    id,
    name,
    glyph,
    roles = ROLES,
    personMark = "kişi",
    personFields = {},
    unitKinds = UNIT_KINDS.map(({ value }) => value),
    modules = MODULE_LIST,
    terms = {},
    presets = {},
    vatPct2 = GENERAL_VAT,
    offer = {},
    logKinds = LOG_KINDS,
    assembly = "person",
    certificateKinds = CERTIFICATE_KINDS.map(({ value }) => value),
    channels = {},
    outputNames = {},
    hasConsentRecords = false,
    setup,
  } = spec;
  if (roles.length === 0 || unitKinds.length === 0)
    throw new TypeError(`${OWNER}: give at least one role and one unit kind`);
  for (const field of Object.keys(personFields))
    if (Object.hasOwn(CONTACT.fields, field))
      throw new TypeError(`${OWNER}: a person already has a field "${field}"`);

  for (const channel of Object.keys(channels))
    if (MEMBERSHIP_CHANNELS.all.includes(channel))
      throw new TypeError(`${OWNER}: the engine already has "${channel}"`);

  const face = (kind: Partial<SetupKind>): ProgramFace => {
    const ownModules = kind.modules ?? modules;
    const own = {
      menu:
        kind.menu ??
        spec.menu ??
        MENU_ITEMS.filter((item) => isInMenu(item, ownModules)),
      modules: ownModules,
    };
    checkProfile(own, {
      owner: OWNER,
      knownItems: MENU_ITEMS,
      knownModules: MODULE_LIST,
      moduleNeeds: MODULE_NEEDS,
    });
    const orphan = own.menu.find((item) => !isInMenu(item, own.modules));
    if (orphan !== undefined)
      throw new TypeError(
        `${OWNER}: the menu item "${orphan}" needs the module "${String(MENU_MODULES[orphan])}"`
      );
    const missing = BASE_MODULES.filter(
      (module) => !own.modules.includes(module)
    );
    if (missing.length > 0)
      throw new TypeError(
        `${OWNER}: every program has the modules ${missing.join(", ")}`
      );
    const lists = mergePresets(
      mergePresets(ENGINE_PRESETS, presets),
      kind.presets
    );
    for (const list of Object.keys(lists.lists))
      if (!(VALUE_LISTS as readonly string[]).includes(list))
        throw new TypeError(`${OWNER}: unknown value list "${list}"`);
    const logs = kind.logKinds ?? logKinds;
    const words = {
      ...(ownModules.includes("logbook") &&
      logs.some(({ value }) => value === "meal")
        ? MEAL_TERMS
        : {}),
      ...terms,
      ...kind.terms,
    };
    // A renamed word the sentences decline brings its forms; a bare label has none.
    ENGINE_TERMS.assertComplete(
      Object.fromEntries(
        Object.entries(words).filter(([key]) =>
          Object.hasOwn(
            ENGINE_TERMS.words,
            `${key.replace(/\.(?:plural|acc|gen|dat|abl)$/, "")}.plural`
          )
        )
      )
    );
    const term = ENGINE_TERMS.of(words);
    const isModuleOn = (module: string): boolean =>
      own.modules.includes(module);
    const contact = contactRecord({
      roles,
      fields: personFields,
      hasGroups: isModuleOn("program"),
      hasPhotoConsent: !hasConsentRecords,
    });
    const hasRights = isModuleOn("attendance") || own.menu.includes("gate");
    const unit = unitRecord(unitKinds);
    const ownRecords = new Map(
      [
        contact,
        unit,
        serviceRecord({ hasRights, offer }),
        enrollmentRecord({
          hasRights,
          hasFlats: hasFlats({ records: [unit] }),
        }),
      ].map((record) => [record.id, record])
    );
    return Object.freeze({
      ...own,
      bar: (kind.bar ?? spec.bar ?? DEFAULT_BAR).filter((figure) =>
        own.menu.includes(BAR_FIGURES[figure].item)
      ),
      start: kind.start ?? (own.menu[0] as MenuItemId),
      terms: ENGINE_TERMS.all(words),
      presets: lists,
      logKinds: logs,
      assembly: kind.assembly ?? assembly,
      certificateKinds: CERTIFICATE_KINDS.filter(({ value }) =>
        certificateKinds.includes(value)
      ),
      records: ALL_RECORDS.map((record) => ownRecords.get(record.id) ?? record),
      hasRights,
      hasCards: own.menu.includes("attendance") || own.menu.includes("gate"),
      mainRole:
        roles.find((role) => term(`role.${role}`) === term("person")) ??
        (roles[0] as PersonRole),
      isModuleOn,
      term,
      lookup: ENGINE_TERMS.lookup(words),
      text: (ref: TextRef) =>
        typeof ref === "string" ? localizeTexts(ref, term) : term(ref.term),
    });
  };

  const base = face({});
  const kinds = new Map(
    (setup?.kinds ?? []).map((kind) => [kind.value, face(kind)])
  );
  return Object.freeze({
    ...base,
    id,
    name,
    glyph,
    roles,
    personMark,
    vatPct2,
    offer,
    setup: setup ?? null,
    channels,
    outputNames,
    forKind: (kind: string | null) =>
      kind === null ? base : (kinds.get(kind) ?? base),
  });
};

export type {
  MenuItemId,
  MembershipProgramDefinition,
  MembershipProgramSpec,
  ProgramFace,
  SetupKind,
};
export { defineMembershipProgram, MENU_ITEMS };
