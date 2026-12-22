/** The marks a lesson's list offers, in the order of its buttons. */
const ATTENDANCE_MARKS = Object.freeze([
  { value: "present", label: "Geldi" },
  { value: "late", label: "Geç geldi" },
  { value: "absent", label: "Gelmedi" },
  { value: "excused", label: "Mazeretli" },
  { value: "sick", label: "Hasta" },
] as const);

type AttendanceMark = (typeof ATTENDANCE_MARKS)[number]["value"];

/** What a mark is on the paper list, printed and typed back in. */
const ATTENDANCE_LETTERS: Readonly<Record<AttendanceMark, string>> =
  Object.freeze({
    present: "+",
    late: "G",
    absent: "Y",
    excused: "M",
    sick: "H",
  });

/** What a person's row in a lesson says beside a mark. */
const ATTENDANCE_STATES = Object.freeze([
  ...ATTENDANCE_MARKS,
  { value: "enrolled", label: "Yeri ayrıldı" },
  { value: "waiting", label: "Bekleme listesinde" },
  { value: "offered", label: "Yer önerildi" },
  { value: "offer_expired", label: "Öneri geçti" },
  { value: "cancelled_on_time", label: "Vaktinde iptal etti" },
  { value: "cancelled_late", label: "Geç iptal etti" },
] as const);

type AttendanceState = (typeof ATTENDANCE_STATES)[number]["value"];

export type { AttendanceMark, AttendanceState };
export { ATTENDANCE_LETTERS, ATTENDANCE_MARKS, ATTENDANCE_STATES };
