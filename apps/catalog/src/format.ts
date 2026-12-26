const PRICE_PATTERN = /^(\d+)(?:\.(\d{1,2}))?$/;
const LEADING_ZEROS = /^0+(?=\d)/;
const THOUSANDS = /\B(?=(\d{3})+(?!\d))/g;

/**
 * A list price as the visitor reads it ("R$ 1.234,50"). The price arrives as a
 * decimal string from the database and is only re-spelled here, never turned into
 * a number, so nothing is rounded (docs/business-rules/money.md).
 */
export function formatPrice(price: string): string {
  const match = PRICE_PATTERN.exec(price);
  if (!match) {
    return price;
  }
  const whole = (match[1] ?? "0").replace(LEADING_ZEROS, "");
  const cents = (match[2] ?? "").padEnd(2, "0");
  return `R$ ${whole.replace(THOUSANDS, ".")},${cents}`;
}

/**
 * The pieces of a list price for a page that sets the symbol and the cents apart: "R$", "1.234" and ",50".
 * Glued back in that order, with a space after the symbol, they are the text of `formatPrice`; null when it is not a price.
 */
export function priceParts(
  price: string
): { cents: string; symbol: string; whole: string } | null {
  const text = formatPrice(price);
  if (text === price) {
    return null;
  }
  const comma = text.lastIndexOf(",");
  return {
    cents: text.slice(comma),
    symbol: "R$",
    whole: text.slice(3, comma),
  };
}

const QUESTION_NAME_LIMIT = 120;
const WHATSAPP_NUMBER = /^[0-9]{10,15}$/;
const BRAZILIAN_MOBILE_WITHOUT_COUNTRY = /^[1-9]{2}9[0-9]{8}$/;

/**
 * WhatsApp link for a number stored as digits. The origin is fixed and the number must be 10 to 15 digits, so
 * nothing else can end up in the address; anything else is no link at all. `wa.me` needs the country code, so a
 * Brazilian mobile number stored without it gets 55; any other number is used as stored.
 * `text` is the message the chat opens with, percent-encoded here.
 */
export function whatsappLink(digits: string, text?: string): string | null {
  if (!WHATSAPP_NUMBER.test(digits)) {
    return null;
  }
  const number = BRAZILIAN_MOBILE_WITHOUT_COUNTRY.test(digits)
    ? `55${digits}`
    : digits;
  const base = `https://wa.me/${number}`;
  return text === undefined ? base : `${base}?text=${encodeURIComponent(text)}`;
}

/** The message a visitor sends from a product page: the name and the address of the page, nothing about price or stock. */
export function productQuestion(name: string, pageUrl: string): string {
  // by code point, so a cut never splits a surrogate pair (encodeURIComponent throws on a lone one)
  const points = Array.from(name);
  const shown =
    points.length > QUESTION_NAME_LIMIT
      ? `${points.slice(0, QUESTION_NAME_LIMIT).join("")}…`
      : name;
  return `Olá! Tenho uma pergunta sobre ${shown}: ${pageUrl}`;
}

interface Contacts {
  instagram: string | null;
  whatsapp: string | null;
}

/** Whether the store published a way to be asked something (a number that is not a link does not count). */
export function hasContact(contacts: Contacts): boolean {
  return (
    (contacts.whatsapp !== null && whatsappLink(contacts.whatsapp) !== null) ||
    Boolean(contacts.instagram)
  );
}

/** What a price-less variant says: neutral, and it points to a contact only when there is one. */
export function noPriceLabel(contacts: Contacts): string {
  return hasContact(contacts) ? "Preço sob consulta" : "Preço não informado";
}

export function instagramLink(handle: string): string {
  return `https://www.instagram.com/${encodeURIComponent(handle)}/`;
}
