import type { ProgramBridge } from "@handijitcom/app-kit";
import {
  createHelpScreenOf,
  DayStart,
  EngineProvider,
  FirstStart,
  ImportPage,
  ProgramFrame,
  ProgramSearch,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import type { ProgramFrameProps } from "@handijitcom/app-kit/program-react";
import { PatternState, useNavigation } from "@handijitcom/app-kit/react";
import type { SearchHit } from "@handijitcom/app-kit/react";
import {
  ALL_RECORDS,
  SETUP_KIND,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { MembershipProgramDefinition } from "@handijitcom/engine-membership-courses-and-dues";
import { useEffect, useMemo, useState } from "react";
import type { FC, ReactElement, ReactNode } from "react";

import { barOf } from "./bar";
import { createDocuments, DocumentsContext } from "./documents";
import { helpOf } from "./help";
import { MENU, SETTINGS_ITEM } from "./menu";
import { AccountPage } from "./pages/AccountPage";
import { AttendancePage } from "./pages/AttendancePage";
import { BankPage } from "./pages/BankPage";
import { CashPage } from "./pages/CashPage";
import { DayEndPage } from "./pages/DayEndPage";
import { DuesPage } from "./pages/DuesPage";
import { DuesRunPage } from "./pages/DuesRunPage";
import { EnrollmentPage } from "./pages/EnrollmentPage";
import { EnrollmentsPage } from "./pages/EnrollmentsPage";
import { EarningsPage } from "./pages/EarningsPage";
import { EnrollPage } from "./pages/EnrollPage";
import { FacilityPage } from "./pages/FacilityPage";
import { FaultPage } from "./pages/FaultPage";
import { ContractPage } from "./pages/ContractPage";
import { PartnersPage } from "./pages/PartnersPage";
import { FundPage } from "./pages/FundPage";
import { LevyPage } from "./pages/LevyPage";
import { MetersPage } from "./pages/MetersPage";
import { SharePage } from "./pages/SharePage";
import { FlowPage } from "./pages/FlowPage";
import { GatePage } from "./pages/GatePage";
import { GroupPage } from "./pages/GroupPage";
import { GroupsPage } from "./pages/GroupsPage";
import { InvoicePage, InvoicesPage } from "./pages/InvoicePages";
import { LatePage } from "./pages/LatePage";
import { LeadsPage } from "./pages/LeadsPage";
import { LessonPage } from "./pages/LessonPage";
import { AssessmentPage } from "./pages/AssessmentPage";
import { EquipmentPage } from "./pages/EquipmentPage";
import { ExamPage } from "./pages/ExamPage";
import { ExamQuestionsPage } from "./pages/ExamQuestionsPage";
import { ExamsPage } from "./pages/ExamsPage";
import { LogbookPage } from "./pages/LogbookPage";
import { MatchesPage } from "./pages/MatchesPage";
import { MatchPage } from "./pages/MatchPage";
import { MeetingPage } from "./pages/MeetingPage";
import { MeetingsPage } from "./pages/MeetingsPage";
import { RollPage } from "./pages/RollPage";
import { MarksPage } from "./pages/MarksPage";
import { PeoplePage } from "./pages/PeoplePage";
import { PersonPage } from "./pages/PersonPage";
import { ReportDetailScreen, ReportsScreen } from "./pages/ReportsScreen";
import { RoutePage } from "./pages/RoutePage";
import { SchedulePage } from "./pages/SchedulePage";
import { ServicePage } from "./pages/ServicePage";
import { ServicesPage } from "./pages/ServicesPage";
import { SettingsScreen } from "./pages/SettingsScreen";
import { SheetPage } from "./pages/SheetPage";
import { StaffPage } from "./pages/StaffPage";
import { toursOf } from "./tours";
import { TermPage } from "./pages/TermPage";
import { TodayPage } from "./pages/TodayPage";
import { UnitPage } from "./pages/UnitPage";
import { UnitsPage } from "./pages/UnitsPage";
import { VisitorsPage } from "./pages/VisitorsPage";
import { isFormRoute } from "./routes";
import type { Route } from "./routes";

/** A field that names one of the staff offers those who work here; one who left keeps their name. */
const WORKING_STAFF = Object.fromEntries(
  ALL_RECORDS.map(({ channel, fields }) => [
    channel,
    Object.fromEntries(
      Object.entries(fields)
        .filter(
          ([, field]) => field.kind === "ref" && field.record === "employee"
        )
        .map(([name]) => [name, { active: true }])
    ),
  ])
);
import { SlotsContext } from "./slots";
import type { MembershipSlots } from "./slots";
import { useEngine } from "./kit";

type MembershipProgramProps = {
  readonly program: MembershipProgramDefinition;
  /** The page's `window.desktop` as a client (`createClient()` of electron/renderer). */
  readonly bridge: ProgramBridge;
  /** What the sector adds to the engine's screens. */
  readonly slots?: MembershipSlots;
};

const NO_SLOTS: MembershipSlots = {};

/** The budget is a tab of the till's page; a form begun for somebody is not another's. */
const TABS = {
  identity: (route: Route): string => {
    const { view, ...asked } = route as Route &
      Readonly<Record<string, string>>;
    if (view === "budget") return "cash";
    if (isFormRoute(route)) return JSON.stringify([view, asked]);
    return "id" in asked ? `${view}:${asked["id"] ?? ""}` : view;
  },
};

/** The page of what the search found (`shell.search`). */
const routeOf = ({ kind, id }: SearchHit): Route | null =>
  kind === "contact"
    ? { view: "person", id: String(id) }
    : kind === "unit" || kind === "group"
      ? { view: kind, id: String(id) }
      : null;

/**
 * Reads the kind of business the file was set up as before any screen is drawn: the menu and the
 * words are that kind's, and so is the page the program opens on.
 */
const KindGate = ({
  program,
  kind,
  onKind,
  children,
}: {
  readonly program: MembershipProgramDefinition;
  /** Undefined until it is read; null when the program is of one kind. */
  readonly kind: string | null | undefined;
  readonly onKind: (kind: string | null) => void;
  readonly children: ReactNode;
}): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const stored = useLoad(
    () =>
      call<Readonly<Record<string, { readonly value: unknown }>>>(
        "core.settings.get",
        { keys: [SETUP_KIND] }
      ),
    []
  );
  const { data } = stored;
  useEffect(() => {
    if (data === null || kind !== undefined) return;
    const chosen = (data[SETUP_KIND]?.value ?? null) as string | null;
    onKind(chosen);
    const { start } = program.forKind(chosen);
    if (start !== "today") navigation.replace(MENU[start].route);
  }, [data, kind, navigation, onKind, program]);
  return (
    // What ran out by today ends before the first screen counts it. The day starts with the reading
    // above, not after it: a large file says that it is being prepared, never an empty window.
    <DayStart channel="enrollment.expire">
      <PatternState
        isLoading={kind === undefined}
        error={stored.error}
        onRetry={stored.reload}
      >
        {children}
      </PatternState>
    </DayStart>
  );
};

/** A whole program on the engine: app-kit's frame with the program's menu and screens. */
const MembershipProgram: FC<MembershipProgramProps> = ({
  program,
  bridge,
  slots = NO_SLOTS,
}) => {
  const glyph = program.glyph as ProgramFrameProps<Route>["glyph"];
  const [kind, setKind] = useState<string | null | undefined>(undefined);
  // An import may be taken back from its message while another screen is open: that screen is
  // then drawn again and reads what is left.
  const [imports, setImports] = useState(0);
  const documents = useMemo(() => createDocuments(bridge), [bridge]);
  const face = useMemo(
    () => ({ ...program, ...program.forKind(kind ?? null) }),
    [program, kind]
  );
  const items = useMemo(
    () =>
      face.menu.flatMap((id) => {
        const { term, label, ...item } = MENU[id];
        return [
          {
            id: id as string,
            ...item,
            label: term === undefined ? label : face.term(term),
          },
          ...(slots.pages ?? [])
            .filter(({ after }) => after === id)
            .map((page) => ({
              id: page.id,
              label: page.label,
              icon: page.icon,
              route: { view: `sector:${page.id}` } as const,
            })),
        ];
      }),
    [face, slots]
  );
  const helpScreenOf = useMemo(
    () => createHelpScreenOf([...items, SETTINGS_ITEM]),
    [items]
  );
  const help = useMemo(
    () => [...helpOf(face), ...(slots.help ?? [])],
    [face, slots]
  );
  const tours = useMemo(
    () => [...toursOf(face, slots.pages), ...(slots.tours ?? [])],
    [face, slots]
  );
  const bar = useMemo(() => barOf(face), [face]);
  const lower = (key: string): string =>
    face.term(key).toLocaleLowerCase("tr-TR");
  const screenOf = (route: Route): ReactNode => {
    switch (route.view) {
      case "today":
        return <TodayPage key={imports} />;
      case "people":
        return (
          <PeoplePage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "person":
        return (
          <PersonPage
            key={route.id}
            id={route.id}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "dues":
        return (
          <DuesPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "account":
        return <AccountPage key={route.id} id={route.id} />;
      case "dues-run":
        return <DuesRunPage />;
      case "late":
        return <LatePage />;
      case "invoices":
        return (
          <InvoicesPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "invoice":
        return <InvoicePage key={route.id} id={route.id} />;
      case "bank":
        return (
          <BankPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "cash":
        return (
          <CashPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "day-end":
        return <DayEndPage />;
      case "share":
        return (
          <SharePage
            {...(route.expense === undefined ? {} : { expense: route.expense })}
          />
        );
      case "meters":
        return <MetersPage />;
      case "budget":
        return (
          <CashPage
            key={`budget ${route.year ?? ""}`}
            tab="budget"
            {...(route.year === undefined ? {} : { year: route.year })}
          />
        );
      case "fund":
        return <FundPage key={route.id} id={route.id} />;
      case "levy":
        return (
          <LevyPage
            {...(route.fund === undefined ? {} : { fund: route.fund })}
          />
        );
      case "services":
        return (
          <ServicesPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "staff":
        return (
          <StaffPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "earnings":
        return (
          <EarningsPage
            {...(route.month === undefined ? {} : { month: route.month })}
          />
        );
      case "enrollments":
        return (
          <EnrollmentsPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "enrollment":
        return <EnrollmentPage key={route.id} id={route.id} />;
      case "enroll":
        return (
          <EnrollPage
            {...(route.lead === undefined ? {} : { lead: route.lead })}
            {...(route.contact === undefined ? {} : { contact: route.contact })}
            {...(route.group === undefined ? {} : { group: route.group })}
          />
        );
      case "leads":
        return (
          <LeadsPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "schedule":
        return <SchedulePage key={imports} />;
      case "attendance":
        return (
          <AttendancePage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "lesson":
        return <LessonPage key={route.id} id={route.id} />;
      case "sheet":
        return <SheetPage />;
      case "units":
        return (
          <UnitsPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "unit":
        return (
          <UnitPage
            key={route.id}
            id={route.id}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "groups":
        return (
          <GroupsPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "term":
        return (
          <TermPage
            {...(route.period === undefined ? {} : { period: route.period })}
          />
        );
      case "group":
        return (
          <GroupPage
            key={route.id}
            id={route.id}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "flow":
        return (
          <FlowPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "route":
        return (
          <RoutePage
            key={route.id}
            id={route.id}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "logbook":
        return (
          <LogbookPage
            key={imports}
            {...(route.group === undefined ? {} : { group: route.group })}
            {...(route.day === undefined ? {} : { day: route.day })}
          />
        );
      case "matches":
        return (
          <MatchesPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "facility":
        return (
          <FacilityPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "fault":
        return (
          <FaultPage key={`${route.id} ${String(imports)}`} id={route.id} />
        );
      case "contracts":
        return (
          <PartnersPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "contract":
        return (
          <ContractPage
            key={`${route.id} ${String(imports)}`}
            id={route.id}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "meetings":
        return (
          <MeetingsPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "meeting":
        return (
          <MeetingPage
            key={`${route.id} ${String(imports)}`}
            id={route.id}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "attendance-roll":
        return <RollPage key={route.id} id={route.id} />;
      case "match":
        return (
          <MatchPage
            key={`${route.id} ${String(imports)}`}
            id={route.id}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "equipment":
        return (
          <EquipmentPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "exams":
        return (
          <ExamsPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "exam":
        return (
          <ExamPage
            key={`${route.id} ${String(imports)}`}
            id={route.id}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "exam-questions":
        return <ExamQuestionsPage key={route.id} id={route.id} />;
      case "assessment":
        return (
          <AssessmentPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "marks":
        return (
          <MarksPage
            key={imports}
            {...(route.template === undefined
              ? {}
              : { template: route.template })}
            {...(route.group === undefined ? {} : { group: route.group })}
            {...(route.period === undefined ? {} : { period: route.period })}
          />
        );
      case "gate":
        return (
          <GatePage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "visitors":
        return (
          <VisitorsPage
            key={imports}
            {...(route.tab === undefined ? {} : { tab: route.tab })}
          />
        );
      case "service":
        return <ServicePage key={route.id} id={route.id} />;
      case "reports":
        return <ReportsScreen />;
      case "report":
        return <ReportDetailScreen key={route.id} id={route.id} />;
      case "import":
        return (
          <ImportPage
            onDone={(outcome) => {
              if (outcome !== "cancelled") setImports((count) => count + 1);
            }}
          />
        );
      case "settings":
        // Not keyed by the section: a screen drawn anew would lose its unsaved fields.
        return (
          <SettingsScreen
            bridge={bridge}
            {...(route.section === undefined ? {} : { section: route.section })}
          />
        );
      default:
        return slots.pages
          ?.find(({ id }) => route.view === `sector:${id}`)
          ?.render(route.id);
    }
  };
  const { setup } = program;
  return (
    <ProgramFrame<Route>
      name={program.name}
      glyph={glyph}
      bridge={bridge}
      initial={{ view: "today" }}
      items={items}
      settings={SETTINGS_ITEM}
      tabs={TABS}
      bar={bar}
      isWriteRoute={isFormRoute}
      search={
        <ProgramSearch<Route>
          routeOf={routeOf}
          placeholder={`${face.term("person")} ya da ${lower(face.menu.includes("groups") ? "group" : "unit")} ara`}
          kindLabels={{
            contact: face.term("person"),
            unit: face.term("unit"),
            group: face.term("group"),
          }}
        />
      }
      help={help}
      tours={tours}
      helpScreenOf={helpScreenOf}
      firstRun={(done) => (
        <FirstStart
          name={program.name}
          glyph={glyph}
          objects={`${lower("person.plural")} ve ${lower("group.plural")}`}
          done={done}
          {...(setup === null || setup === undefined
            ? {}
            : {
                setup: {
                  label: setup.label,
                  options: setup.kinds.map(({ value, label, description }) => ({
                    value,
                    label,
                    ...(description === undefined ? {} : { description }),
                  })),
                  save: ([chosen], call) =>
                    call("core.setup.apply", { kind: chosen }),
                },
              })}
        />
      )}
    >
      {(route) => (
        <EngineProvider
          profile={face}
          terms={face.lookup}
          records={face.records}
          refFilters={WORKING_STAFF}
        >
          <KindGate program={program} kind={kind} onKind={setKind}>
            <DocumentsContext value={documents}>
              <SlotsContext value={slots}>{screenOf(route)}</SlotsContext>
            </DocumentsContext>
          </KindGate>
        </EngineProvider>
      )}
    </ProgramFrame>
  );
};

export type { MembershipProgramProps };
export { MembershipProgram };
