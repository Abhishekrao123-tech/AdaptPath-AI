import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import JSZip from 'jszip';
import { IngestedFileManifest } from '../shared/types.js';

export interface ParsedSection {
  reference: string;
  heading: string;
  content: string;
  language?: string;
}

export interface ParsedDocument {
  manifest: IngestedFileManifest;
  rawText: string;
  sections: ParsedSection[];
}

const CODE_EXTENSIONS = new Set([
  '.py',
  '.js',
  '.ts',
  '.tsx',
  '.jsx',
  '.cpp',
  '.cc',
  '.c',
  '.h',
  '.hpp',
  '.java',
  '.sql',
  '.json',
  '.yaml',
  '.yml',
  '.go',
  '.rs',
  '.sh',
]);

const TEXT_EXTENSIONS = new Set([
  '.txt',
  '.md',
  '.markdown',
  '.vtt',
  '.srt',
  '.log',
  '.csv',
  '.rst',
]);

function decodeXmlEntities(xml: string): string {
  return xml
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

function estimateRawMinutes(text: string, isCode: boolean): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  const lines = text.split('\n').length;
  if (isCode) {
    // Reading & tracing raw code takes ~0.35 min per non-empty line, min 12
    const nonEmptyLines = text.split('\n').filter((l) => l.trim().length > 0).length;
    return Math.max(12, Math.min(180, Math.round(nonEmptyLines * 0.45)));
  }
  // Studying technical prose/slides/transcripts ~ 110 words/min study rate + comprehension
  return Math.max(10, Math.min(210, Math.round((words / 110) * 1.4) + Math.round(lines * 0.05)));
}

const NOISE_HEADING_PATTERNS = [
  /^(?:course\s+name|course\s+code|course\s+overview|syllabus)$/i,
  /^(?:module|unit|chapter|lecture|part|session)\s*\d*(?:\s*[:\-–].*)?$/i,
  /^(?:agenda|table\s+of\s+contents|contents|outline|topics\s+covered)$/i,
  /^(?:thank\s+you|thanks|questions\??|q\s*&\s*a|references|bibliography|further\s+reading|summary\s+slide)$/i,
  /^(?:welcome|title\s+slide|instructor|presented\s+by)$/i,
];

const EXAMPLE_HEADING_REGEX =
  /^(?:example|real[- ]?life\s+analogy|analogy|case\s+study|illustration|worked\s+example|sample\s+problem|scenario|walkthrough)\s*[:\-–]?/i;

function countMeaningfulWords(text: string): number {
  return text
    .replace(/\[?(?:Slide|Speaker\s+Notes|Lines?)\s*\d*[:\-–]?\]?/gi, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => /[A-Za-z0-9]{2,}/.test(w)).length;
}

function isNoiseSlideOrSection(heading: string, content: string): boolean {
  const clean = heading.replace(/^#+\s*/, '').trim();
  if (NOISE_HEADING_PATTERNS.some((rx) => rx.test(clean))) {
    // Only keep if it has substantial body text (> 45 words) beyond a cover label
    return countMeaningfulWords(content) < 45;
  }
  if (isExampleOrAnalogySlide(clean, content)) {
    return false;
  }
  return countMeaningfulWords(content) < 25;
}

function isExampleOrAnalogySlide(heading: string, content: string): boolean {
  const clean = heading.replace(/^#+\s*/, '').trim();
  if (EXAMPLE_HEADING_REGEX.test(clean)) return true;
  const firstLine = content.split('\n').find((l) => l.trim().length > 0)?.trim() || '';
  return EXAMPLE_HEADING_REGEX.test(firstLine);
}

function filterAndMergeSections(
  rawSections: ParsedSection[],
  fallbackText: string,
  fileName: string,
): ParsedSection[] {
  const filtered: ParsedSection[] = [];

  for (const sec of rawSections) {
    if (!sec.language && isExampleOrAnalogySlide(sec.heading, sec.content)) {
      if (filtered.length > 0) {
        const prev = filtered[filtered.length - 1];
        prev.reference = `${prev.reference} + ${sec.reference} (Example)`;
        prev.content = `${prev.content}\n\n[${sec.reference} — ${sec.heading}]\n${sec.content}`;
        continue;
      }
    }

    if (!sec.language && isNoiseSlideOrSection(sec.heading, sec.content)) {
      continue;
    }

    filtered.push({ ...sec });
  }

  // Fallback for tiny valid test files (<25 words total) so non-empty docs aren't dropped to zero
  if (filtered.length === 0 && fallbackText.trim().length > 15) {
    if (rawSections.length > 0) {
      const nonNoise = rawSections.find(
        (s) => !NOISE_HEADING_PATTERNS.some((rx) => rx.test(s.heading.trim())),
      );
      if (nonNoise) return [nonNoise];
    }
    return [
      {
        reference: 'Full Document',
        heading: path.basename(fileName, path.extname(fileName)),
        content: fallbackText.trim(),
      },
    ];
  }

  return filtered;
}

function splitTextIntoSections(rawText: string, fileName: string): ParsedSection[] {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const lines = normalized.split('\n');
  const sections: ParsedSection[] = [];
  let currentHeading = path.basename(fileName, path.extname(fileName));
  let currentRef = 'Lines 1-1';
  let startLine = 1;
  let buffer: string[] = [];

  const flush = (endLine: number) => {
    const body = buffer.join('\n').trim();
    if (body.length > 20) {
      sections.push({
        reference: `Lines ${startLine}-${endLine}`,
        heading: currentHeading,
        content: body,
      });
    }
    buffer = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    const mdHeaderMatch = trimmed.match(/^#{1,3}\s+(.+)$/);
    const slideMatch = trimmed.match(/^\[?(?:Slide|Section|Module|Topic)\s*\d*\s*[:\-–]\s*(.+?)\]?$/i);
    const allCapsHeader =
      trimmed.length > 4 &&
      trimmed.length < 70 &&
      /^[A-Z0-9][A-Z0-9\s\-_/:&]+$/.test(trimmed) &&
      /[A-Z]{3}/.test(trimmed);

    if (mdHeaderMatch || slideMatch || allCapsHeader) {
      if (buffer.length > 0) {
        flush(i);
      }
      currentHeading = (mdHeaderMatch?.[1] || slideMatch?.[1] || trimmed).trim();
      startLine = i + 1;
      currentRef = `Lines ${startLine}`;
      buffer.push(line);
    } else {
      buffer.push(line);
      // Also split overly large blocks (~50+ lines) at blank lines
      if (buffer.length >= 45 && trimmed === '') {
        flush(i + 1);
        startLine = i + 2;
      }
    }
  }

  flush(lines.length);

  if (sections.length === 0 && normalized.length > 0) {
    sections.push({
      reference: currentRef || `Lines 1-${lines.length}`,
      heading: path.basename(fileName),
      content: normalized,
    });
  }

  return filterAndMergeSections(sections, normalized, fileName);
}

function splitCodeIntoSections(rawText: string, fileName: string, ext: string): ParsedSection[] {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const lang = ext.replace('.', '').toLowerCase();
  const lines = normalized.split('\n');
  const sections: ParsedSection[] = [];
  let currentHeading = `${path.basename(fileName)} Overview`;
  let startLine = 1;
  let buffer: string[] = [];

  const symbolRegex =
    /^(?:export\s+)?(?:async\s+)?(?:function|class|interface|type|def|CREATE\s+TABLE|CREATE\s+INDEX|public\s+class|private\s+|const\s+\w+\s*=\s*(?:async\s+)?\(|func\s+)/i;

  const flush = (endLine: number) => {
    const body = buffer.join('\n').trim();
    if (body.length > 20) {
      sections.push({
        reference: `Lines ${startLine}-${endLine}`,
        heading: currentHeading,
        content: body,
        language: lang,
      });
    }
    buffer = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (symbolRegex.test(trimmed) && buffer.length >= 12) {
      flush(i);
      startLine = i + 1;
      const nameMatch = trimmed.match(
        /(?:function|class|interface|type|def|TABLE|INDEX|const|func)\s+([A-Za-z0-9_]+)/i,
      );
      currentHeading = nameMatch
        ? `${nameMatch[1]} (${path.basename(fileName)})`
        : `${path.basename(fileName)} L${startLine}`;
    }
    buffer.push(line);
  }
  flush(lines.length);

  if (sections.length === 0) {
    sections.push({
      reference: `Lines 1-${lines.length}`,
      heading: path.basename(fileName),
      content: normalized,
      language: lang,
    });
  }

  return sections;
}

async function parseDocxBuffer(buffer: Buffer, fileName: string): Promise<{ text: string; sections: ParsedSection[]; partial: boolean; note: string }> {
  const zip = await JSZip.loadAsync(buffer);
  const docFile = zip.file('word/document.xml');
  if (!docFile) {
    throw new Error('Missing word/document.xml inside DOCX archive');
  }
  const xml = await docFile.async('string');
  const paragraphs = xml.split(/<\/w:p>/i);
  const lines: string[] = [];
  for (const p of paragraphs) {
    const isHeading = /<w:pStyle[^>]*w:val="Heading/i.test(p);
    const runs = Array.from(p.matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/gi)).map((m) =>
      decodeXmlEntities(m[1]),
    );
    const line = runs.join('').trim();
    if (line) {
      lines.push(isHeading ? `## ${line}` : line);
    }
  }
  const text = lines.join('\n');
  const sections = splitTextIntoSections(text, fileName);
  return {
    text,
    sections,
    partial: false,
    note: `Parsed DOCX XML (${lines.length} paragraphs, ${sections.length} sections)`,
  };
}

async function parsePptxBuffer(buffer: Buffer): Promise<{ text: string; sections: ParsedSection[]; partial: boolean; note: string }> {
  const zip = await JSZip.loadAsync(buffer);
  const slideNames = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide(\d+)\.xml$/i.test(name))
    .sort((a, b) => {
      const numA = parseInt(a.match(/slide(\d+)\.xml/i)?.[1] || '0', 10);
      const numB = parseInt(b.match(/slide(\d+)\.xml/i)?.[1] || '0', 10);
      return numA - numB;
    });

  if (slideNames.length === 0) {
    throw new Error('No slide XML entries found in PPTX archive');
  }

  const sections: ParsedSection[] = [];
  const allSlidesText: string[] = [];

  for (const slidePath of slideNames) {
    const slideNum = slidePath.match(/slide(\d+)\.xml/i)?.[1] || '?';
    const slideXml = await zip.file(slidePath)!.async('string');
    const textParts = Array.from(slideXml.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/gi)).map(
      (m) => decodeXmlEntities(m[1]).trim(),
    );

    const notesPath = `ppt/notesSlides/notesSlide${slideNum}.xml`;
    let notesText = '';
    if (zip.file(notesPath)) {
      const notesXml = await zip.file(notesPath)!.async('string');
      const notesParts = Array.from(notesXml.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/gi)).map(
        (m) => decodeXmlEntities(m[1]).trim(),
      );
      notesText = notesParts.filter(Boolean).join(' ');
    }

    const combinedLines = textParts.filter(Boolean);
    const title = combinedLines[0] || `Slide ${slideNum}`;
    const body = [
      combinedLines.join('\n'),
      notesText ? `\nSpeaker Notes: ${notesText}` : '',
    ]
      .join('')
      .trim();

    if (body) {
      allSlidesText.push(`[Slide ${slideNum}: ${title}]\n${body}`);
      sections.push({
        reference: `Slide ${slideNum}`,
        heading: title,
        content: body,
      });
    }
  }

  const fullText = allSlidesText.join('\n\n');
  const cleanSections = filterAndMergeSections(sections, fullText, 'deck.pptx');

  return {
    text: fullText,
    sections: cleanSections,
    partial: false,
    note: `Parsed PPTX deck (${slideNames.length} slides, ${cleanSections.length} conceptual sections)`,
  };
}

async function parsePdfBuffer(buffer: Buffer, fileName: string): Promise<{ text: string; sections: ParsedSection[]; partial: boolean; note: string }> {
  try {
    // Dynamic import avoids pdf-parse startup test-file quirks in some environments
    const pdfParseModule = await import('pdf-parse/lib/pdf-parse.js').catch(
      async () => await import('pdf-parse'),
    );
    const pdfParse = (pdfParseModule.default || pdfParseModule) as (
      buf: Buffer,
    ) => Promise<{ text: string; numpages?: number }>;
    const result = await pdfParse(buffer);
    const cleanText = (result.text || '').replace(/\u0000/g, '').trim();
    if (cleanText.length > 20) {
      const sections = splitTextIntoSections(cleanText, fileName);
      return {
        text: cleanText,
        sections,
        partial: false,
        note: `Parsed PDF (${result.numpages || 1} pages, ${sections.length} sections)`,
      };
    }
  } catch {
    // Fall through to safe text-stream fallback
  }

  // Fallback: extract readable text strings from raw PDF stream safely (chunked to avoid V8 max string error)
  const MAX_SCAN_BYTES = 24 * 1024 * 1024;
  const scanSlice =
    buffer.length > MAX_SCAN_BYTES ? buffer.subarray(0, MAX_SCAN_BYTES) : buffer;
  const extractedFromStreams = extractTextFromPdfBufferChunk(scanSlice);
  const printableFallback = extractedFromStreams.trim();

  if (printableFallback.length > 20) {
    const sections = splitTextIntoSections(printableFallback, fileName);
    return {
      text: printableFallback,
      sections,
      partial: true,
      note: `Fallback PDF stream extraction (${sections.length} sections)`,
    };
  }

  return {
    text: '',
    sections: [],
    partial: true,
    note: 'PDF contained no extractable text layer (may be scanned images)',
  };
}

function unescapePdfLiteral(raw: string): string {
  return raw
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, ' ')
    .replace(/\\t/g, ' ')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\');
}

function extractReadableLiterals(text: string): string[] {
  const out: string[] = [];
  // Prefer PDF text operators (BT...ET / Tj / TJ) and general parenthesized text
  const matches = text.matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)/g);
  for (const m of matches) {
    const candidate = unescapePdfLiteral(m[1]).replace(/\s+/g, ' ').trim();
    if (
      candidate.length >= 4 &&
      candidate.length <= 240 &&
      /[A-Za-z]{3}/.test(candidate) &&
      !/^[\x00-\x1f\s]+$/.test(candidate)
    ) {
      // Filter out noisy binary-looking runs
      const alphaNum = (candidate.match(/[A-Za-z0-9\s.,;:'"!?()\-_/]/g) || [])
        .length;
      if (alphaNum / candidate.length >= 0.8) {
        out.push(candidate);
      }
    }
  }
  return out;
}

function extractTextFromPdfBufferChunk(chunk: Buffer): string {
  const collected: string[] = [];
  let totalChars = 0;
  const MAX_COLLECTED_CHARS = 300_000;

  const streamMarker = Buffer.from('stream');
  const endStreamMarker = Buffer.from('endstream');
  let offset = 0;

  while (offset < chunk.length && totalChars < MAX_COLLECTED_CHARS) {
    const sIdx = chunk.indexOf(streamMarker, offset);
    if (sIdx === -1) break;

    let dataStart = sIdx + streamMarker.length;
    if (chunk[dataStart] === 0x0d && chunk[dataStart + 1] === 0x0a) {
      dataStart += 2;
    } else if (chunk[dataStart] === 0x0a || chunk[dataStart] === 0x0d) {
      dataStart += 1;
    } else {
      offset = sIdx + 6;
      continue;
    }

    const eIdx = chunk.indexOf(endStreamMarker, dataStart);
    if (eIdx === -1) break;

    const streamLen = eIdx - dataStart;
    // Skip large binary/image streams (> 256 KB); PDF page text streams are small
    if (streamLen > 12 && streamLen <= 256 * 1024) {
      const slice = chunk.subarray(dataStart, eIdx);
      let decoded = '';
      try {
        decoded = zlib.inflateSync(slice).toString('latin1');
      } catch {
        // Might be uncompressed text stream
        decoded = slice.toString('latin1');
      }
      if (decoded.includes('BT') || decoded.includes('Tj') || decoded.includes('TJ')) {
        const parts = extractReadableLiterals(decoded);
        if (parts.length > 0) {
          const line = parts.join(' ');
          collected.push(line);
          totalChars += line.length;
        }
      }
    }

    offset = eIdx + endStreamMarker.length;
  }

  // Also check uncompressed outline / metadata titles if very little found
  if (totalChars < 200) {
    const rawLatin = chunk.toString('latin1');
    const titleMatches = rawLatin.matchAll(/\/Title\s*\(([^()]{3,160})\)/g);
    for (const tm of titleMatches) {
      const clean = unescapePdfLiteral(tm[1]).trim();
      if (/[A-Za-z]{3}/.test(clean)) {
        collected.push(`## ${clean}`);
        totalChars += clean.length;
      }
    }
    if (totalChars < 100) {
      const fallbackParts = extractReadableLiterals(rawLatin).slice(0, 600);
      if (fallbackParts.length > 0) {
        collected.push(fallbackParts.join(' '));
      }
    }
  }

  return collected.join('\n\n');
}

async function parseLargePdfFile(
  filePath: string,
  fileName: string,
  sizeBytes: number,
): Promise<ParsedDocument> {
  const id = `file_${Buffer.from(fileName).toString('base64url').slice(0, 12)}_${Date.now().toString(36)}`;
  const CHUNK_SIZE = 8 * 1024 * 1024; // 8 MB sliding chunks
  const OVERLAP = 256 * 1024;
  const MAX_TOTAL_TEXT = 350_000;

  const fh = await fs.open(filePath, 'r');
  const collectedChunks: string[] = [];
  let totalChars = 0;

  try {
    let position = 0;
    const readBuf = Buffer.allocUnsafe(CHUNK_SIZE);

    while (position < sizeBytes && totalChars < MAX_TOTAL_TEXT) {
      const { bytesRead } = await fh.read(readBuf, 0, CHUNK_SIZE, position);
      if (bytesRead <= 0) break;

      const slice = readBuf.subarray(0, bytesRead);
      const text = extractTextFromPdfBufferChunk(slice);
      if (text.trim().length > 0) {
        collectedChunks.push(text);
        totalChars += text.length;
      }

      if (bytesRead < CHUNK_SIZE) break;
      position += CHUNK_SIZE - OVERLAP;
    }
  } finally {
    await fh.close();
  }

  const rawText = collectedChunks.join('\n\n').trim();
  if (!rawText) {
    return {
      manifest: {
        id,
        fileName,
        extension: '.pdf',
        sizeBytes,
        extractedChars: 0,
        sectionCount: 0,
        rawEstimatedMinutes: 0,
        status: 'empty',
        statusMessage:
          'Large PDF contained no extractable text layer (likely scanned images/slides without OCR)',
        preview: '',
      },
      rawText: '',
      sections: [],
    };
  }

  const sections = splitTextIntoSections(rawText, fileName);
  return {
    manifest: {
      id,
      fileName,
      extension: '.pdf',
      sizeBytes,
      extractedChars: rawText.length,
      sectionCount: sections.length,
      rawEstimatedMinutes: estimateRawMinutes(rawText, false),
      status: 'partial',
      statusMessage: `Streamed large PDF (${(sizeBytes / (1024 * 1024)).toFixed(1)} MB, ${sections.length} sections extracted)`,
      preview: rawText.slice(0, 220).replace(/\s+/g, ' '),
    },
    rawText,
    sections,
  };
}

export async function parseUploadedFileFromPath(
  fileName: string,
  filePath: string,
  sizeBytes: number,
): Promise<ParsedDocument> {
  const ext = path.extname(fileName).toLowerCase() || '.txt';
  const LARGE_PDF_THRESHOLD = 35 * 1024 * 1024;
  if (ext === '.pdf' && sizeBytes > LARGE_PDF_THRESHOLD) {
    return parseLargePdfFile(filePath, fileName, sizeBytes);
  }
  const buffer = await fs.readFile(filePath);
  return parseUploadedFile(fileName, buffer);
}

export async function parseUploadedFile(
  fileName: string,
  buffer: Buffer,
): Promise<ParsedDocument> {
  const ext = path.extname(fileName).toLowerCase() || '.txt';
  const id = `file_${Buffer.from(fileName).toString('base64url').slice(0, 12)}_${Date.now().toString(36)}`;

  try {
    if (buffer.length === 0) {
      return {
        manifest: {
          id,
          fileName,
          extension: ext,
          sizeBytes: 0,
          extractedChars: 0,
          sectionCount: 0,
          rawEstimatedMinutes: 0,
          status: 'empty',
          statusMessage: 'File is empty (0 bytes)',
          preview: '',
        },
        rawText: '',
        sections: [],
      };
    }

    let rawText = '';
    let sections: ParsedSection[] = [];
    let partial = false;
    let statusMessage = '';

    if (ext === '.pdf') {
      const res = await parsePdfBuffer(buffer, fileName);
      rawText = res.text;
      sections = res.sections;
      partial = res.partial;
      statusMessage = res.note;
    } else if (ext === '.docx') {
      const res = await parseDocxBuffer(buffer, fileName);
      rawText = res.text;
      sections = res.sections;
      partial = res.partial;
      statusMessage = res.note;
    } else if (ext === '.pptx') {
      const res = await parsePptxBuffer(buffer);
      rawText = res.text;
      sections = res.sections;
      partial = res.partial;
      statusMessage = res.note;
    } else if (CODE_EXTENSIONS.has(ext)) {
      rawText = buffer.toString('utf8').replace(/\u0000/g, '').trim();
      sections = splitCodeIntoSections(rawText, fileName, ext);
      statusMessage = `Parsed ${ext.slice(1).toUpperCase()} source (${sections.length} code modules/blocks)`;
    } else if (TEXT_EXTENSIONS.has(ext)) {
      rawText = buffer.toString('utf8').replace(/\u0000/g, '').trim();
      sections = splitTextIntoSections(rawText, fileName);
      statusMessage = `Parsed text/markdown (${sections.length} sections)`;
    } else {
      // Best-effort UTF-8 fallback for unknown extensions
      rawText = buffer.toString('utf8').replace(/[\u0000-\u0008\u000E-\u001F]/g, '').trim();
      sections = splitTextIntoSections(rawText, fileName);
      partial = true;
      statusMessage = `Best-effort text extraction (${sections.length} sections)`;
    }

    if (!rawText.trim()) {
      return {
        manifest: {
          id,
          fileName,
          extension: ext,
          sizeBytes: buffer.length,
          extractedChars: 0,
          sectionCount: 0,
          rawEstimatedMinutes: 0,
          status: 'empty',
          statusMessage: statusMessage || 'No readable text extracted from file',
          preview: '',
        },
        rawText: '',
        sections: [],
      };
    }

    const isCode = CODE_EXTENSIONS.has(ext);
    return {
      manifest: {
        id,
        fileName,
        extension: ext,
        sizeBytes: buffer.length,
        extractedChars: rawText.length,
        sectionCount: sections.length,
        rawEstimatedMinutes: estimateRawMinutes(rawText, isCode),
        status: partial ? 'partial' : 'parsed',
        statusMessage,
        preview: rawText.slice(0, 220).replace(/\s+/g, ' '),
      },
      rawText,
      sections,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown parse error';
    // Last-ditch safe fallback so uploads NEVER crash
    const fallbackText = buffer
      .toString('utf8')
      .replace(/[^\x20-\x7E\n\r\t]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (fallbackText.length > 40) {
      const sections = splitTextIntoSections(fallbackText, fileName);
      return {
        manifest: {
          id,
          fileName,
          extension: ext,
          sizeBytes: buffer.length,
          extractedChars: fallbackText.length,
          sectionCount: sections.length,
          rawEstimatedMinutes: estimateRawMinutes(fallbackText, false),
          status: 'partial',
          statusMessage: `Recovered text via safe fallback (${msg})`,
          preview: fallbackText.slice(0, 220),
        },
        rawText: fallbackText,
        sections,
      };
    }

    return {
      manifest: {
        id,
        fileName,
        extension: ext,
        sizeBytes: buffer.length,
        extractedChars: 0,
        sectionCount: 0,
        rawEstimatedMinutes: 0,
        status: 'error',
        statusMessage: `Could not parse ${fileName}: ${msg}`,
        preview: '',
      },
      rawText: '',
      sections: [],
    };
  }
}
