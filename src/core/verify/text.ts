// Text from a project, an answer or an AI, made safe to show. Control characters could hide or rewrite what the user reads
// before saying yes ("\r", colours, "clear line", right-to-left tricks). Joiners stay, Hindi and emoji need them.

const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b\u200e\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;

/** For longer text: line breaks and tabs stay. */
export const visible = (s: string) => s.replace(/\r\n/g, '\n').replace(HIDDEN, '').replace(/\t/g, '  ');
/** For names and commands: always one line, and a line break is shown. */
export const oneLine = (s: string, max = 300) => {
  const t = visible(s.replace(/\r?\n|\r/g, ' ⏎ ')).replace(/ {2,}/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max)} … (${t.length - max} more characters)` : t;
};
