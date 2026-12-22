import type { ProgramBridge } from "@handijitcom/app-kit";
import { createAttachmentClient } from "@handijitcom/domain-attachment";
import type { AttachmentApi } from "@handijitcom/domain-attachment";
import { ATTACHMENTS_CHANNEL } from "@handijitcom/engine-membership-courses-and-dues";
import { createContext, useContext } from "react";

/** The documents' half of main, as the panel calls it. */
const createDocuments = ({ invoke }: ProgramBridge): AttachmentApi =>
  createAttachmentClient((method, args) =>
    invoke(ATTACHMENTS_CHANNEL, { method, args })
  );

const DocumentsContext = createContext<AttachmentApi | null>(null);

const useDocuments = (): AttachmentApi => {
  const documents = useContext(DocumentsContext);
  if (documents === null)
    throw new Error("useDocuments needs MembershipProgram above it");
  return documents;
};

export { createDocuments, DocumentsContext, useDocuments };
