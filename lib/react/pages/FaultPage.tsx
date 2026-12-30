import { formatDay } from "@handijitcom/app-kit";
import {
  ProgramRecordDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { RecordPage, Reference, TableCard } from "@handijitcom/app-kit/react";
import { ConfirmDialog, DataTable } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { AssignDialog, CloseFaultDialog } from "../dialogs/facility";
import { ReasonDialog } from "../dialogs/reason";
import { faultStatus } from "../facility";
import { Facts } from "../facts";
import {
  attempt,
  formFields,
  textOf,
  toast,
  useEngine,
  useOpen,
  useSaid,
  useScreenNavigation,
} from "../kit";
import type { Row } from "../kit";

/** A fault of the same kind in the same place, closed not long ago (`facility.repeats`). */
type Repeat = {
  readonly id: string;
  readonly completedOn: string;
  readonly workDone: string;
};

/** Arıza: what is broken, who sees to it, what was done, and whether it keeps coming back. */
const FaultPage = ({ id }: { readonly id: string }): ReactElement => {
  const { call, recordOf, term } = useEngine();
  const navigation = useScreenNavigation();
  const open = useOpen();
  const said = useSaid();
  const [act, setAct] = useState<
    "assign" | "close" | "edit" | "reopen" | "cancel" | "remove" | null
  >(null);
  const close = (): void => setAct(null);
  const load = useLoad(
    async () => ({
      row: await call<Row>("facility.request:get", id),
      repeats: await call<readonly Repeat[]>("facility.repeats", { fault: id }),
    }),
    [id]
  );
  const { row = null, repeats = [] } = load.data ?? {};
  const status = row?.["status"];
  const isOpen = status === "open" || status === "assigned";
  const back = (): void => navigation.navigate({ view: "facility" });
  const changed = (text: string): Promise<void> => {
    load.reload();
    return said(text, load.reload);
  };
  const title =
    row === null
      ? term("fault")
      : `${textOf(row, "unit_name") ?? ""} · ${textOf(row, "fault_kind_name") ?? ""}`;
  const staff = row === null ? null : textOf(row, "staff");
  const assignee = row === null ? null : textOf(row, "assignee");
  const nextStep =
    status === "open"
      ? { label: "Ata", isWrite: true, onClick: () => setAct("assign") }
      : status === "assigned"
        ? { label: "Kapat", isWrite: true, onClick: () => setAct("close") }
        : null;
  return (
    <>
      <RecordPage
        title={title}
        {...(row === null
          ? {}
          : {
              status: faultStatus(row),
              meta: [
                `${formatDay(String(row["opened_on"]))} günü bildirildi`,
                assignee,
              ]
                .filter(Boolean)
                .join(" · "),
            })}
        back={{ label: term("facility"), onClick: back }}
        {...(nextStep === null ? {} : { nextStep })}
        actions={[
          ...(status === "open"
            ? [
                {
                  id: "close",
                  label: "Atamadan kapat",
                  isWrite: true,
                  onSelect: () => setAct("close"),
                },
              ]
            : []),
          ...(status === "assigned"
            ? [
                {
                  id: "assign",
                  label: "Başkasına ata",
                  isWrite: true,
                  onSelect: () => setAct("assign"),
                },
              ]
            : []),
          ...(isOpen
            ? [
                {
                  id: "edit",
                  label: "Düzenle",
                  isWrite: true,
                  onSelect: () => setAct("edit"),
                },
                {
                  id: "cancel",
                  label: "Arızayı iptal et",
                  isDanger: true,
                  isWrite: true,
                  onSelect: () => setAct("cancel"),
                },
              ]
            : []),
          ...(status === "closed"
            ? [
                {
                  id: "reopen",
                  label: "Yeniden aç",
                  isWrite: true,
                  onSelect: () => setAct("reopen"),
                },
              ]
            : []),
          ...(status === "open" || status === "cancelled"
            ? [
                {
                  id: "remove",
                  label: "Arızayı sil",
                  isDanger: true,
                  isWrite: true,
                  onSelect: () => setAct("remove"),
                },
              ]
            : []),
        ]}
        isLoading={load.isLoading && row === null}
        error={load.error}
        onRetry={load.reload}
        testId="fault"
        tabs={[
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content:
              row === null ? null : (
                <>
                  <Facts
                    title="Bilgiler"
                    record="fault"
                    row={row}
                    fields={[
                      "detail",
                      "unit",
                      "reporter",
                      ...(isOpen
                        ? ["assignee"]
                        : ["assignee", "work_done", "completed_on"]),
                    ]}
                    openers={{
                      unit: open("unit", row["unit"] as string),
                      reporter: open(
                        "person",
                        row["reporter"] as string | null
                      ),
                    }}
                  />
                  {repeats.length > 0 && (
                    <TableCard title="Son 90 günde aynı yerde aynı tür arıza">
                      <DataTable<Repeat>
                        label="Son 90 günde aynı yerde aynı tür arıza"
                        rows={repeats}
                        getRowKey={(each) => each.id}
                        emptyMessage=""
                        columns={[
                          {
                            key: "on",
                            readOnly: "log",
                            label: "Kapandığı gün",
                            isAlwaysVisible: true,
                            render: (each) => (
                              <Reference
                                text={formatDay(each.completedOn)}
                                onOpen={open("fault", each.id)}
                              />
                            ),
                          },
                          {
                            key: "work",
                            readOnly: "log",
                            label: "Yapılan iş",
                            render: ({ workDone }) => workDone,
                          },
                        ]}
                      />
                    </TableCard>
                  )}
                </>
              ),
          },
        ]}
      />
      {row === null || act === null ? null : act === "assign" ? (
        <AssignDialog
          fault={id}
          staff={
            staff === null ? null : { id: staff, name: assignee as string }
          }
          vendor={staff === null ? (assignee ?? "") : ""}
          onClose={close}
          onSaved={(name) => void changed(`Arıza ${name} adına yazıldı.`)}
        />
      ) : act === "close" ? (
        <CloseFaultDialog
          fault={id}
          onClose={close}
          onSaved={() => void changed("Arıza kapandı.")}
        />
      ) : act === "edit" ? (
        <ProgramRecordDialog
          record="fault"
          row={row}
          // Who sees to it is changed by its own step, where a firm may be written too.
          fields={formFields(recordOf("fault")).filter(
            (field) => field !== "staff"
          )}
          title={title}
          onClose={close}
          onSaved={() => {
            close();
            load.reload();
          }}
        />
      ) : act === "remove" ? (
        <ConfirmDialog
          isOpen
          variant="destructive"
          title="Arıza silinsin mi?"
          description="Yanlış yazılan arıza listeden kalkar."
          confirmLabel="Sil"
          onClose={close}
          onConfirm={() =>
            attempt(async () => {
              await call("facility.request:remove", {
                id,
                version: row.version,
              });
              navigation.replace({ view: "facility" });
              toast.success("Arıza silindi.");
            })
          }
        />
      ) : (
        <ReasonDialog
          key={act}
          title={
            act === "reopen" ? "Arıza yeniden açılsın" : "Arıza iptal edilsin"
          }
          submitLabel={act === "reopen" ? "Yeniden aç" : "İptal et"}
          onClose={close}
          onSubmit={async (reason) => {
            await call(`facility.${act}`, { fault: id, reason });
            await changed(
              act === "reopen" ? "Arıza yeniden açıldı." : "Arıza iptal edildi."
            );
          }}
        />
      )}
    </>
  );
};

export { FaultPage };
