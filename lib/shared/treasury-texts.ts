import type { TreasuryTextOverrides } from "@handijitcom/domain-treasury";

/** What a till or a bank refuses, in this program's words: a "hesap" here is what a member owes. */
const TREASURY_WORDS: TreasuryTextOverrides = {
  validation: {
    fixedAfterCreate:
      "Türü ve açılış bakiyesi sonradan değişmez. İçindeki para yanlışsa “Para girişi ya da çıkışı” ile düzeltin.",
  },
  errors: {
    ACCOUNT_NOT_FOUND:
      "Kasa ya da banka bulunamadı. Liste yenilenmiş olabilir; yeniden seçin.",
    ACCOUNT_INACTIVE:
      "“{name}” kullanımda değil. Yeniden kullanıma alın ya da başka bir kasa veya banka seçin.",
    INSUFFICIENT_BALANCE:
      "“{name}” içinde yeterli para yok (içindeki {balance}). Tutarı düşürün, başka bir kasa ya da banka seçin; elinizde para varsa önce “Para girişi ya da çıkışı” ile yazın.",
    CURRENCY_MISMATCH:
      "Para birimleri uyuşmuyor: işlem {expected}, seçilen yer {actual}. Aynı para birimindeki bir kasa ya da banka seçin.",
    SAME_ACCOUNT: "Paranın çıktığı ve gittiği yer aynı olamaz.",
    NOT_CASH_ACCOUNT: "Gün sonu yalnız kasada yapılır.",
    BALANCE_NOT_ZERO:
      "“{name}” içinde hâlâ {balance} var. Önce başka bir kasaya ya da bankaya aktarın, sonra kullanımdan kaldırın.",
  },
};

export { TREASURY_WORDS };
