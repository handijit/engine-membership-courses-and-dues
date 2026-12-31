import { normalizePhone } from "@handijitcom/tr";

/** What a phone that is no number of Türkiye is refused with, as every card says it. */
const PHONE_PROBLEM = "Telefon numarası 10 haneli olmalı (0532 123 45 67).";

/** Whether a phone may be kept: none, or one that is dialled and shown. */
const isPhoneOrEmpty = (phone: string): boolean =>
  phone.trim() === "" || normalizePhone(phone) !== undefined;

export { isPhoneOrEmpty, PHONE_PROBLEM };
