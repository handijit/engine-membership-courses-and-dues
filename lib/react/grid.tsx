import { EditableGrid, useReadOnly } from "@handijitcom/app-kit/react";
import type { ReactElement } from "react";

/** app-kit's grid, whose cells are only read while the program is read-only: nothing typed is lost. */
const WriteGrid = <Row,>({
  isReadOnly = false,
  ...grid
}: Parameters<typeof EditableGrid<Row>>[0]): ReactElement => {
  const isLocked = useReadOnly() !== null;
  return <EditableGrid<Row> {...grid} isReadOnly={isLocked || isReadOnly} />;
};

export { WriteGrid };
