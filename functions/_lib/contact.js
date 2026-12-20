// Keeps contact details out of free text, so clients and maalems meet through Maalem's own buttons.
// The same rule runs in the browser (public/js/app.js, hasContact) for an early, inline message.

const toLatinDigits = (s) => s
  .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
  .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0));

const NUMBER_RUN = /(?:\+|00)?\d(?:[\s.\-()/_]{0,3}\d){7,}/g;
const LINK = /(?:https?:\/\/|www\.|wa\.me|t\.me|\b[\w-]+\.(?:com|ma|net|org|me|io|fr|co|app|link)\b)/i;
const EMAIL = /[\w.+-]+@[\w-]+\.[a-z]{2,}/i;
const HANDLE = /(?:^|\s)@[\w.]{3,}/;

export function hasContact(text) {
  if (!text) return false;
  const s = toLatinDigits(String(text));
  for (const m of s.match(NUMBER_RUN) || []) {
    const d = m.replace(/\D/g, '');
    if (d.length >= 10 || (d.length === 9 && /^[5-7]/.test(d))) return true;
  }
  return LINK.test(s) || EMAIL.test(s) || HANDLE.test(s);
}
