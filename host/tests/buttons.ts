// The runs in which the QA presses the buttons: a few screens at a time, each dialog on a sample of
// its own (one that deletes or cancels a record closes those after it), and Ayarlar card by card.
const CONTROLS = [
  "button",
  "a[href]",
  '[role="button"]',
  '[role="link"]',
  '[role="menuitem"]',
  '[role="tab"]',
  'input[type="button"]',
  'input[type="submit"]',
  "summary",
  'input[type="checkbox"]',
  'input[type="radio"]',
  '[role="switch"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="menuitemcheckbox"]',
  '[role="menuitemradio"]',
].join(", ");
/** The left menu and the figures are the same on every screen: the first run presses them. */
const EVERYWHERE = [
  'nav:has(a[href="#today"]) *',
  'nav:has(a[href="#settings"]) *',
  ".hd-status-bar *",
].join(", ");
/** The sections of Ayarlar with the ids of their cards: all of them stand on one page. */
const SECTIONS: Readonly<Record<string, string>> = {
  Firma: "company",
  "Mesaj metinleri": "messages",
  "Belge serileri": "series",
  "Belge seçenekleri": "documents",
  Cihazlar: "devices",
  Görünüm: "display",
  "İçe ve dışa aktarma": "transfer",
  Yedekleme: "backup",
  "Örnek veri": "sample",
  Lisans: "license",
};
const SETTINGS = "Ayarlar: ";
const GROUP = 3;

type Named = {
  readonly name: string;
  readonly dialogs?: readonly { readonly name: string }[];
};
/** A button of the dialog, not of the page behind it. */
const IN_DIALOG = `:is(dialog, [role="dialog"], [role="alertdialog"]) :is(${CONTROLS})`;
type Pressed<Route extends Named> = {
  readonly routes: Route[];
  readonly buttons: { selector: string };
};

/** What a run is called: its screens, or the one dialog. */
export const titleOf = (routes: readonly Named[]): string =>
  routes
    .map(({ name, dialogs = [] }) =>
      [
        name,
        ...(routes.length === 1 && dialogs.length === 1
          ? dialogs.map((each) => each.name)
          : []),
      ].join(" › ")
    )
    .join(", ");

/** The runs of the buttons: a few screens at a time, then each section of Ayarlar on its own card. */
export const pressedOf = <Route extends Named>(
  all: readonly Route[]
): readonly Pressed<Route>[] => {
  const screens = all.filter(({ name }) => !name.startsWith(SETTINGS));
  return [
    ...Array.from({ length: Math.ceil(screens.length / GROUP) }, (_, at) => ({
      routes: screens
        .slice(at * GROUP, (at + 1) * GROUP)
        .map((route) => ({ ...route, dialogs: [] })),
      buttons: {
        selector: at === 0 ? CONTROLS : `:is(${CONTROLS}):not(${EVERYWHERE})`,
      },
    })),
    ...screens.flatMap((route) =>
      (route.dialogs ?? []).map((dialog) => ({
        routes: [{ ...route, tabs: [], dialogs: [dialog] }],
        buttons: { selector: IN_DIALOG },
      }))
    ),
    ...all
      .filter(({ name }) => name.startsWith(SETTINGS))
      .map((route) => {
        const id = SECTIONS[route.name.slice(SETTINGS.length)];
        if (id === undefined) throw new Error(`${route.name} is no section`);
        return {
          routes: [route],
          buttons: {
            selector: `#hd-settings-${id} :is(${CONTROLS})`,
          },
        };
      }),
  ];
};
