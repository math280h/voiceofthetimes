/**
 * Helpers for rendering Discord-supplied text safely in logs.
 *
 * Side-effect free and unit tested (see logFormat.test.ts).
 */

/**
 * Map of special Unicode characters (e.g. mathematical sans-serif italic, which
 * Discord users sometimes use for channel names) to their ASCII equivalents.
 */
const LOG_CHAR_MAP: Record<string, string> = {
  𝘢: 'a',
  𝘣: 'b',
  𝘤: 'c',
  𝘥: 'd',
  𝘦: 'e',
  𝘧: 'f',
  𝘨: 'g',
  𝘩: 'h',
  𝘪: 'i',
  𝘫: 'j',
  𝘬: 'k',
  𝘭: 'l',
  𝘮: 'm',
  𝘯: 'n',
  𝘰: 'o',
  𝘱: 'p',
  𝘲: 'q',
  𝘳: 'r',
  𝘴: 's',
  𝘵: 't',
  𝘶: 'u',
  𝘷: 'v',
  𝘸: 'w',
  𝘹: 'x',
  𝘺: 'y',
  𝘻: 'z',
  𝘈: 'A',
  𝘉: 'B',
  𝘊: 'C',
  𝘋: 'D',
  𝘌: 'E',
  𝘍: 'F',
  𝘎: 'G',
  𝘏: 'H',
  𝘐: 'I',
  𝘑: 'J',
  𝘒: 'K',
  𝘓: 'L',
  𝘔: 'M',
  𝘕: 'N',
  𝘖: 'O',
  𝘗: 'P',
  𝘘: 'Q',
  𝘙: 'R',
  𝘚: 'S',
  𝘛: 'T',
  𝘜: 'U',
  𝘝: 'V',
  𝘞: 'W',
  𝘟: 'X',
  𝘠: 'Y',
  𝘡: 'Z',
  '˚': '°', // Convert ring to degree symbol
};

/**
 * Normalize special Unicode characters to readable ASCII for logging.
 */
export function normalizeForLog(text: string): string {
  return Array.from(text)
    .map((char) => LOG_CHAR_MAP[char] ?? char)
    .join('');
}
