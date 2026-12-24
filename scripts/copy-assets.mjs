import { cpSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const distDir = resolve(root, 'dist');
const nodesDir = resolve(root, 'nodes');

mkdirSync(resolve(distDir, 'icons'), { recursive: true });
cpSync(resolve(nodesDir, 'fivesocket-config.html'), resolve(distDir, 'fivesocket-config.html'));
cpSync(resolve(nodesDir, 'fivesocket.html'), resolve(distDir, 'fivesocket.html'));
cpSync(resolve(nodesDir, 'icons', 'fivesocket.svg'), resolve(distDir, 'icons', 'fivesocket.svg'));
