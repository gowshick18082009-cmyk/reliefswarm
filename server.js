import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MAX_ADVISOR_BODY_BYTES,
  createRateLimiter,
  getAdvisorResponse,
  validateAdvisorPayload
} from './src/advisor/advisorService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname);
const PORT = Number(process.env.PORT) || 3000;
const allowAdviseRequest = createRateLimiter({ maxRequests: 12, windowMs: 60000 });

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8'
});

/**
 * Resolves a request URL safely inside ROOT_DIR without allowing path traversal.
 * @param {string} urlPath - Raw request URL path.
 * @returns {string | null} Absolute path if valid, otherwise null.
 */
function resolveSafePath(urlPath) {
  const cleanPath = urlPath.split('?')[0].split('#')[0];
  let decoded;
  try {
    decoded = decodeURIComponent(cleanPath);
  } catch {
    return null;
  }
  const relativePath = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  const resolved = path.resolve(ROOT_DIR, relativePath);
  const rootPrefix = ROOT_DIR.endsWith(path.sep) ? ROOT_DIR : `${ROOT_DIR}${path.sep}`;
  if (resolved !== ROOT_DIR && !resolved.startsWith(rootPrefix)) {
    return null;
  }
  return resolved;
}

function sendJson(res, statusCode, body) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(JSON.stringify(body));
}

function readLimitedJsonBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error('Payload too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(JSON.parse(text));
      } catch {
        reject(Object.assign(new Error('Invalid JSON'), { statusCode: 400 }));
      }
    });
    req.on('error', () => {
      reject(Object.assign(new Error('Request stream error'), { statusCode: 400 }));
    });
  });
}

async function handleAdviseEndpoint(req, res) {
  const clientIp = req.socket?.remoteAddress || 'local';
  if (!allowAdviseRequest(clientIp)) {
    sendJson(res, 429, { error: 'Rate limit exceeded. Please wait a moment.' });
    return;
  }

  let parsedBody;
  try {
    parsedBody = await readLimitedJsonBody(req, MAX_ADVISOR_BODY_BYTES);
  } catch (err) {
    sendJson(res, err.statusCode || 400, { error: err.message });
    return;
  }

  const validation = validateAdvisorPayload(parsedBody);
  if (!validation.valid) {
    sendJson(res, 400, { error: validation.error });
    return;
  }

  const advice = await getAdvisorResponse(validation.value);
  sendJson(res, 200, advice);
}

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (req.method === 'POST' && urlPath === '/api/advise') {
    await handleAdviseEndpoint(req, res);
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }

  const filePath = resolveSafePath(req.url || '/');
  if (!filePath) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  try {
    const stat = await fs.stat(filePath);
    const targetPath = stat.isDirectory() ? path.join(filePath, 'index.html') : filePath;
    const ext = path.extname(targetPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const content = await fs.readFile(targetPath);

    res.writeHead(200, {
      'Content-Type': contentType,
      'X-Content-Type-Options': 'nosniff'
    });
    if (req.method === 'HEAD') {
      res.end();
    } else {
      res.end(content);
    }
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`ReliefSwarm server running at http://localhost:${PORT}`);
});
