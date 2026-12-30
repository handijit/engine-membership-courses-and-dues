import { addDays } from "@handijitcom/date";
import type { TemplateDefinition } from "@handijitcom/doc-template";
import {
  ATTENDANCE_LETTERS,
  ATTENDANCE_STATES,
  GROUP,
  OUTPUT_NAMES,
} from "@handijitcom/engine-membership-courses-and-dues";

import type { AttendanceBook } from "./attendance-book";
import type { Schedule } from "./schedule";
import { fileName } from "./file-name";
import type { MembershipWorld } from "./world";
import { dayText } from "./rows";

const TIMETABLE: TemplateDefinition = {
  key: "membership.timetable",
  name: OUTPUT_NAMES["timetable"] as string,
  kind: "list",
  paper: "A4-landscape",
  source: `{{> letterhead}}
<table class="hd-table">
<thead><tr>{{#each days as day}}<th>{{day.name}}<br>{{day.date}}</th>{{/each}}</tr></thead>
<tbody><tr>
{{#each days as day}}
<td style="vertical-align: top">{{#each day.lessons as lesson}}<p><strong>{{lesson.hours}}</strong><br>{{lesson.title}}{{#each lesson.places as place}}<br>{{place}}{{/each}}</p>{{/each}}</td>
{{/each}}
</tr></tbody>
</table>
{{> footer}}`,
};

const SHEET: TemplateDefinition = {
  key: "membership.attendance-sheet",
  name: OUTPUT_NAMES["attendance-sheet"] as string,
  kind: "list",
  paper: "A4-landscape",
  source: `{{> letterhead}}
<table class="hd-table">
<thead><tr><th>Ad</th>{{#each sessions as session}}<th class="hd-center">{{session.day}}<br>{{session.hour}}</th>{{/each}}</tr></thead>
<tbody>
{{#each people as person}}
<tr><td>{{person.name}}</td>{{#each person.marks as mark}}<td class="hd-center">{{mark}}</td>{{/each}}</tr>
{{/each}}
</tbody>
</table>
<p class="hd-muted">{{legend}}</p>
<div class="hd-signs">
<div><div class="hd-sign__title">{{signer}}</div><div class="hd-sign__caption">İmza</div></div>
</div>
{{> footer}}`,
};

const DAYS = [
  "Pazartesi",
  "Salı",
  "Çarşamba",
  "Perşembe",
  "Cuma",
  "Cumartesi",
  "Pazar",
];

/** What a square of the sheet says; a mark with no letter is one that is not marked on paper. */
const LETTERS: Readonly<Record<string, string>> = Object.freeze({
  ...ATTENDANCE_LETTERS,
  cancelled_late: "İ",
});
const LEGEND = Object.entries(LETTERS)
  .map(
    ([status, letter]) =>
      `${letter}: ${ATTENDANCE_STATES.find(({ value }) => value === status)?.label as string}`
  )
  .join(" · ");

/** The papers of the lessons: a week's plan, and a group's list to be marked by hand. */
const registerLessonOutputs = (
  {
    outputs,
    program,
    record,
  }: Pick<MembershipWorld, "outputs" | "program" | "record">,
  {
    book,
    schedule,
  }: { readonly book: AttendanceBook; readonly schedule: Schedule }
): void => {
  const text = (value: unknown): string | undefined =>
    typeof value === "string" ? value : undefined;
  outputs.register({
    // The record is the week's Monday; a group, a teacher or a room narrows it.
    code: "timetable",
    fileName: (monday, { group }) =>
      fileName(
        "timetable",
        typeof group === "string"
          ? record(GROUP.id).get(group)?.["name"]
          : null,
        monday
      ),
    layouts: { "A4-landscape": TIMETABLE },
    data: (monday, company, params) => {
      const narrowed = Object.fromEntries(
        ["group", "instructor", "room"].flatMap((key) => {
          const value = text(params[key]);
          return value === undefined ? [] : [[key, value]];
        })
      );
      const lessons = schedule
        .board({ ...narrowed, from: monday, to: addDays(monday, 6) })
        .filter(({ status }) => status !== "cancelled");
      return {
        company,
        document: {
          title: (OUTPUT_NAMES["timetable"] as string).toLocaleUpperCase("tr"),
          subtitle: `${dayText(monday)} – ${dayText(addDays(monday, 6))}`,
        },
        days: DAYS.map((name, index) => {
          const date = addDays(monday, index);
          return {
            name,
            date: dayText(date),
            lessons: lessons
              .filter(({ startsAt }) => startsAt.startsWith(date))
              .map((lesson) => ({
                hours: `${lesson.startsAt.slice(11)}–${lesson.endsAt.slice(11)}`,
                title: lesson.title,
                places: [lesson.instructorName, lesson.roomName].filter(
                  (place) => place !== null
                ),
              })),
          };
        }),
      };
    },
  });
  outputs.register({
    code: "attendance-sheet",
    fileName: (_group, { from, to }, { document }) =>
      fileName(
        "attendance-sheet",
        (document as { subtitle: string }).subtitle,
        `${String(from)} ${String(to)}`
      ),
    layouts: { "A4-landscape": SHEET },
    data: (group, company, params) => {
      const sheet = book.sheet({
        group,
        from: params["from"] as string,
        to: params["to"] as string,
      });
      return {
        company,
        document: {
          title: (OUTPUT_NAMES["attendance-sheet"] as string).toLocaleUpperCase(
            "tr"
          ),
          subtitle: sheet.name,
        },
        sessions: sheet.sessions.map(({ startsAt }) => ({
          day: `${startsAt.slice(8, 10)}.${startsAt.slice(5, 7)}`,
          hour: startsAt.slice(11),
        })),
        people: sheet.people.map(({ name, marks }) => ({
          name,
          marks: sheet.sessions.map(({ id }) =>
            marks[id] === undefined ? "–" : (LETTERS[marks[id] ?? ""] ?? "")
          ),
        })),
        legend: LEGEND,
        signer: program.term("staff"),
      };
    },
  });
};

export { registerLessonOutputs };
