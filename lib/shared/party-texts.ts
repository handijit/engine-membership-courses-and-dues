import type { PartyTextOverrides } from "@handijitcom/domain-party";

const HAS_MOVEMENTS =
  "Borcu ya da ödemesi olan kişi silinmez. Ayrıldıysa sayfasında durumunu “Ayrıldı” yapın.";

/** What a person's card or account refuses, in this program's words. */
const PARTY_WORDS: PartyTextOverrides = {
  errors: {
    contactNotFound: "Kayıt bulunamadı; silinmiş olabilir.",
    contactHasMovements: HAS_MOVEMENTS,
    accountHasMovements: "Borcu ya da ödemesi olan kayıt silinmez.",
    taxNumberTaken: "Bu numara “{name}” kaydında yazılı.",
  },
};

export { PARTY_WORDS };
