import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkMath from 'remark-math';

let parser;

export function parseAcademicMarkdown(body) {
  // The Owner editor and its models share the same parser dependencies.
  // Initialize after the browser has loaded those modules.
  parser ??= unified().use(remarkParse).use(remarkMath);
  return parser.parse(body);
}
