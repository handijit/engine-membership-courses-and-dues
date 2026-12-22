import { addDays } from "@handijitcom/date";
import type {
  AssetTypeId,
  MeterReading,
  ObjectDetail,
  ObjectId,
} from "@handijitcom/domain-asset";
import {
  membershipError,
  METER_KINDS,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { MeterKind } from "@handijitcom/engine-membership-courses-and-dues";

import type { MembershipWorld } from "./world";

/** The kind of object a flat's meter is: it stands in its flat and is no place of its own. */
const METER_TYPE = "meter";
/** Marks what was written when a meter was changed: that day is no round of reading. */
const CHANGED = "change";
/** Readings are kept in thousandths of the meter's unit; the factor brings the use to `Qty4`. */
const FACTOR = 10;

type MeterRow = {
  readonly unit: string;
  readonly name: string;
  readonly last: { readonly on: string; readonly value: number } | null;
};
type Reading = { readonly unit: string; readonly value: number };

type Meters = {
  /** The flats with what each one's meter showed last. */
  readonly sheet: (kind: MeterKind) => readonly MeterRow[];
  readonly read: (given: {
    readonly kind: MeterKind;
    readonly on: string;
    readonly rows: readonly Reading[];
  }) => number;
  /** A meter taken off with its last value, and the one put in its place with its first. */
  readonly replace: (given: {
    readonly kind: MeterKind;
    readonly unit: string;
    readonly on: string;
    readonly last: number;
    readonly first: number;
  }) => void;
  /** What was used between two rounds of reading, the latest first. */
  readonly rounds: (
    kind: MeterKind
  ) => readonly { readonly to: string; readonly from: string }[];
  /** What a flat used between two days, `Qty4`; null when it was not read on both sides. */
  readonly used: (
    kind: MeterKind,
    unit: string,
    period: { readonly from: string; readonly to: string }
  ) => number | null;
};

const figure = (thousandths: number): string =>
  (thousandths / 1000).toLocaleString("tr-TR", { maximumFractionDigits: 3 });

const createMeters = (
  { clock, data, services: { assets } }: MembershipWorld,
  flats: () => readonly { readonly id: string; readonly name: string }[]
): Meters => {
  const labelOf = (kind: MeterKind): string =>
    (METER_KINDS.find(({ value }) => value === kind) as { label: string })
      .label;
  const all = data.db.prepare(
    `SELECT o.id, o.status FROM asset_object o JOIN asset_type y ON y.id = o.type_id
     WHERE y.code = '${METER_TYPE}' AND o.parent_id = ? AND o.note = ? AND o.deleted_at IS NULL ORDER BY o.created_at, o.id`
  );
  const metersOf = (
    unit: string,
    kind: MeterKind
  ): readonly { readonly id: ObjectId; readonly status: string }[] =>
    all.all(unit, kind) as { id: ObjectId; status: string }[];
  const current = (unit: string, kind: MeterKind): ObjectId | null =>
    metersOf(unit, kind).find(({ status }) => status === "active")?.id ?? null;
  const flatOf = (unit: string): { readonly id: string; name: string } => {
    const flat = flats().find(({ id }) => id === unit);
    if (flat === undefined)
      throw membershipError(
        "NOT_FOUND",
        "Daire bulunamadı; silinmiş olabilir."
      );
    return flat;
  };
  const put = (unit: string, kind: MeterKind): ObjectId =>
    assets.objects.save({
      id: null,
      typeId: (assets.objectTypes.getByCode(METER_TYPE) as { id: AssetTypeId })
        .id,
      parentId: unit as ObjectId,
      name: labelOf(kind),
      code: `${flatOf(unit).name} / ${labelOf(kind)}`,
      note: kind,
      meterFactor: FACTOR,
    });
  /** Writes a value down; the same day's earlier one was a slip. */
  const post = (
    meter: ObjectId,
    unit: string,
    { on, value }: { readonly on: string; readonly value: number },
    note = ""
  ): void => {
    const before = assets.meters.last(meter);
    if (before?.day === on)
      assets.meters.void(before.id, "Aynı gün yeniden okundu");
    const { flag }: MeterReading = assets.meters.post({
      objectId: meter,
      value,
      note,
      at: clock.at(on, "00:01", clock.now),
    });
    if (flag !== null)
      throw membershipError(
        "INVALID",
        flag === "backward"
          ? `${flatOf(unit).name}: ${figure(value)}, önceki okumadan düşük. Sayaç değiştiyse “Sayaç değişti” ile yazın.`
          : `${flatOf(unit).name}: ${figure(value)}, sonraki okumadan yüksek.`,
        "value"
      );
  };
  const checkDay = (on: string): void => {
    if (on > clock.today())
      throw membershipError("INVALID", "Gün bugünden sonra olamaz.", "on");
  };

  return {
    sheet: (kind) =>
      flats().map(({ id, name }) => {
        const meter = current(id, kind);
        const last = meter === null ? null : assets.meters.last(meter);
        return {
          unit: id,
          name,
          last: last === null ? null : { on: last.day, value: last.value },
        };
      }),
    read: ({ kind, on, rows }) => {
      checkDay(on);
      for (const { unit, value } of rows)
        post(current(unit, kind) ?? put(unit, kind), unit, { on, value });
      return rows.length;
    },
    replace: ({ kind, unit, on, last, first }) => {
      checkDay(on);
      const old = current(unit, kind);
      if (old === null)
        throw membershipError(
          "WRONG_STATUS",
          "Bu dairenin henüz okuması yok; yeni değeri okuma olarak yazın."
        );
      post(old, unit, { on, value: last }, CHANGED);
      const kept = assets.objects.get(old) as ObjectDetail;
      const name = `${labelOf(kind)} (eski ${String(metersOf(unit, kind).length)})`;
      assets.objects.save({
        ...kept,
        name,
        code: `${flatOf(unit).name} / ${name}`,
        status: "retired",
      });
      post(put(unit, kind), unit, { on, value: first }, CHANGED);
    },
    rounds: (kind) => {
      const days = (
        data.db
          .prepare(
            `SELECT DISTINCT date(r.read_at, '+3 hours') AS day FROM asset_meter_reading r
               JOIN asset_object o ON o.id = r.object_id JOIN asset_type y ON y.id = o.type_id
             WHERE y.code = '${METER_TYPE}' AND o.note = ? AND r.kind = 'reading' AND r.voided_by IS NULL AND r.note <> '${CHANGED}'
             ORDER BY day DESC`
          )
          .all(kind) as { day: string }[]
      ).map(({ day }) => day);
      return days.slice(0, -1).map((to, index) => ({
        to,
        // What was read on a day closes the days before it.
        from: addDays(days[index + 1] as string, 1),
      }));
    },
    used: (kind, unit, period) => {
      const known = assets.meters
        .consumption(
          metersOf(unit, kind).map(({ id }) => id),
          period
        )
        .flatMap(({ consumption }) => consumption ?? []);
      return known.length === 0
        ? null
        : known.reduce((sum, each) => sum + each, 0);
    },
  };
};

export type { MeterRow, Meters };
export { createMeters, METER_TYPE };
