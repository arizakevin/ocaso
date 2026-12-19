// Serves the harness on 127.0.0.1 for trying the built extension in a normal
// browser tab:  /test/harness/page.html  and  /ext/popup/index.html?tab=<url>
// /ext/ is dist/. Extension pages get the API stub added, since they have no
// Safari around them here.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 4179);
const types = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.config': 'text/plain'};

http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    let rel = decodeURIComponent(url.pathname);
    const base = rel.startsWith('/ext/') ? path.join(root, 'dist') : path.join(root, 'test');
    rel = rel.startsWith('/ext/') ? rel.slice(5) : rel.replace(/^\/test\//, '');
    const file = path.join(base, rel);
    if (!file.startsWith(base + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404).end('Not found');
        return;
    }
    let body = fs.readFileSync(file);
    if (base.endsWith('dist') && file.endsWith('.html')) {
        body = body.toString().replace('<head>', '<head>\n    <script src="/test/harness/stub.js"></script>');
    }
    res.writeHead(200, {'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store'});
    res.end(body);
}).listen(port, '127.0.0.1', () => console.log(`Harness on http://127.0.0.1:${port}/test/harness/page.html`));
