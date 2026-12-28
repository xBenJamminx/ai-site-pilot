import { fileURLToPath } from 'node:url';
import express from 'express';
import { createHandler } from 'ai-site-pilot/api';
import { toNodeHandler } from 'ai-site-pilot/node';
import { siteContent } from './site.js';

const app = express();

app.post('/api/chat', toNodeHandler(createHandler({ siteContent, builtInActions: true })));

// Serve the widget from your own server, or load it from a CDN as in ../html
const widget = fileURLToPath(import.meta.resolve('ai-site-pilot/widget.js'));
app.get('/widget.js', (req, res) => res.sendFile(widget));

app.use(express.static('public'));

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`http://localhost:${port}`));
