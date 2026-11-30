import {readFile} from 'node:fs/promises';
import path from 'node:path';

// Raw inline CSS in esbuild test fixtures keeps package-relative URLs.
// Production Vite rewrites these URLs to hashed assets under the site base.
export function serveFixtureMathFont(root, request, response) {
  const match = request.url?.match(/^\/fonts\/(KaTeX_[a-z0-9_-]+\.(woff2?|ttf))$/i);
  if (!match) return false;
  readFile(path.join(root, 'node_modules', 'katex', 'dist', 'fonts', match[1]))
    .then(bytes => response.writeHead(200, {'Content-Type': 'font/' + match[2]}).end(bytes))
    .catch(() => response.writeHead(404).end());
  return true;
}
