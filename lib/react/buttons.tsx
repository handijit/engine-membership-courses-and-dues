import { WriteButton } from "@handijitcom/app-kit/react";
import { UISize, UIVariant } from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";

/** What is done with a row, beside it; greyed while the program is read-only. */
const RowButton = ({
  label,
  isWrite = true,
  onClick,
}: {
  readonly label: string;
  /** `false`: it reads or prints, and stays open while the program is read-only. */
  readonly isWrite?: boolean;
  readonly onClick: () => void | Promise<void>;
}): ReactElement => (
  <WriteButton
    type="button"
    variant={UIVariant.SECONDARY}
    size={UISize.SMALL}
    isWrite={isWrite}
    onClick={onClick}
  >
    {label}
  </WriteButton>
);

/** The buttons of a row side by side. */
const RowButtons = ({
  children,
}: {
  readonly children: ReactNode;
}): ReactElement => <span className="hd-membership-actions">{children}</span>;

export { RowButton, RowButtons };
