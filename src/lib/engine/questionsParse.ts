import type { ImportError, OptionIndex, QuestionInput, QuestionTag } from '@/lib/types';

/** Split one CSV line with double-quote escaping. */
function splitCsv(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQ) {
      if (c === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQ = false;
        }
      } else {
        cur += c;
      }
    } else if (c === '"') {
      inQ = true;
    } else if (c === ',') {
      out.push(cur);
      cur = '';
    } else {
      cur += c;
    }
  }
  out.push(cur);
  return out;
}

function parseTag(raw: string): QuestionTag | null {
  const t = raw.trim().toLowerCase();
  if (t === '' || t === 'unknowable' || t === 'u') return 'unknowable';
  if (t === 'knowable' || t === 'k') return 'knowable';
  return null;
}

/**
 * Paste format: one question per non-empty line; tab-separated if the line has
 * a tab, else CSV. Columns: question, A, B, C, D, correct letter, tag, fun fact, themes.
 */
export function parseQuestionRows(text: string): { questions: QuestionInput[]; errors: ImportError[] } {
  const questions: QuestionInput[] = [];
  const errors: ImportError[] = [];
  const lines = String(text ?? '').split(/\r\n|\n|\r/);
  let first = true;
  lines.forEach((raw, idx) => {
    const lineNo = idx + 1;
    if (raw.trim() === '') return;
    const cells = (raw.includes('\t') ? raw.split('\t') : splitCsv(raw)).map((c) => c.trim());
    if (first) {
      first = false;
      if (cells[0]?.toLowerCase() === 'question') return;
    }
    if (cells.length < 6) {
      errors.push({ line: lineNo, message: 'Needs at least 6 columns: question, four options and the correct letter' });
      return;
    }
    const [q, a, b, c, d, letter, tagRaw = '', fact = '', themesRaw = ''] = cells;
    if (q === '') {
      errors.push({ line: lineNo, message: 'Question text is empty' });
      return;
    }
    const options = [a, b, c, d] as [string, string, string, string];
    if (options.some((o) => o === '')) {
      errors.push({ line: lineNo, message: 'An option is empty' });
      return;
    }
    if (new Set(options.map((o) => o.toLowerCase())).size !== 4) {
      errors.push({ line: lineNo, message: 'Options must all differ' });
      return;
    }
    const li = 'ABCD'.indexOf(letter.toUpperCase());
    if (letter.length !== 1 || li < 0) {
      errors.push({ line: lineNo, message: 'Correct letter must be A, B, C or D' });
      return;
    }
    const tag = parseTag(tagRaw);
    if (!tag) {
      errors.push({ line: lineNo, message: 'Tag must be knowable or unknowable' });
      return;
    }
    const themes = themesRaw
      .split(/[|;]/)
      .map((t) => t.trim().toLowerCase())
      .filter((t) => t !== '');
    questions.push({
      text: q,
      options,
      correctIndex: li as OptionIndex,
      tag,
      themes,
      funFact: fact === '' ? null : fact,
    });
  });
  return { questions, errors };
}
