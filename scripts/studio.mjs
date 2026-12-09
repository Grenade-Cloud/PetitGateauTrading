#!/usr/bin/env node
// ============================================================================
// ATELIER IA LOCAL (STUDIO SERVER) — PetitGateauTrading
// Serveur local 100 % Node.js 22 (0 dépendance npm) qui :
//   1. Sert `Guide_Interactif_PetitGateauTrading.html` en local
//   2. Relaye les discussions de l'Atelier IA via `cloudrun/llm_provider.mjs`
//      (0 problème CORS, réutilise automatiquement votre `.env` ou la clé saisie)
//   3. Enregistre directement `strategy/my_strategy.mjs` et
//      `backtest/my_strategy_backtest.py` (avec sauvegarde `.bak` automatique)
//   4. Exécute `cloudrun/selftest.mjs` et `backtest/my_strategy_backtest.py`
//      en 1 clic pour boucler avec votre IA !
//
// Usage : node scripts/studio.mjs [--port 4173]
// ============================================================================

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ENV_KEY_BY_PROVIDER, resolveAiConfig, generateText } from '../cloudrun/llm_provider.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

// Chargement simple de .env à la racine (sans écraser les variables déjà exportées)
function loadDotEnv() {
  const envPath = path.join(ROOT, '.env');
  if (!fs.existsSync(envPath)) return false;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
  return true;
}

const envLoaded = loadDotEnv();
const portArgIdx = process.argv.indexOf('--port');
const PORT = Number(
  (portArgIdx >= 0 ? process.argv[portArgIdx + 1] : null) || process.env.PORT || 4173
);
const HOST = '127.0.0.1';

const GUIDE_PATH = path.join(ROOT, 'Guide_Interactif_PetitGateauTrading.html');
const JS_TARGET = path.join(ROOT, 'strategy', 'my_strategy.mjs');
const PY_TARGET = path.join(ROOT, 'backtest', 'my_strategy_backtest.py');

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 1_500_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Corps de requête trop volumineux.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('JSON invalide.'));
      }
    });
    req.on('error', reject);
  });
}

function runSubprocess(bin, args, timeoutMs) {
  return new Promise(resolve => {
    execFile(bin, args, { cwd: ROOT, env: process.env, timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      const exitCode = err ? (typeof err.code === 'number' ? err.code : 1) : 0;
      resolve({
        ok: exitCode === 0,
        exitCode,
        stdout: String(stdout || ''),
        stderr: String(stderr || (err && !stderr ? err.message : ''))
      });
    });
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);

  try {
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/Guide_Interactif_PetitGateauTrading.html')) {
      if (!fs.existsSync(GUIDE_PATH)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Guide_Interactif_PetitGateauTrading.html introuvable.');
        return;
      }
      const html = fs.readFileSync(GUIDE_PATH, 'utf8');
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store'
      });
      res.end(html);
      return;
    }

    if (req.method === 'GET' && url.pathname.startsWith('/docs/images/')) {
      const fileName = path.basename(url.pathname);
      if (!/^[a-zA-Z0-9._-]+\.(png|jpg|jpeg|webp)$/i.test(fileName)) {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Nom de fichier invalide.');
        return;
      }
      const imgPath = path.join(ROOT, 'docs', 'images', fileName);
      if (!fs.existsSync(imgPath)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Image introuvable.');
        return;
      }
      const ext = path.extname(fileName).toLowerCase();
      const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
      res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'public, max-age=3600' });
      res.end(fs.readFileSync(imgPath));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/health') {
      const aiCfg = resolveAiConfig(process.env);
      sendJson(res, 200, {
        ok: true,
        envLoaded,
        aiEnabled: aiCfg.enabled,
        aiProvider: aiCfg.provider,
        aiModel: aiCfg.models?.[0] || ''
      });
      return;
    }

    if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
      const contentType = String(req.headers['content-type'] || '').toLowerCase();
      if (!contentType.includes('application/json')) {
        sendJson(res, 415, { ok: false, error: 'Content-Type application/json requis.' });
        return;
      }
      const originHeader = String(req.headers.origin || req.headers.referer || '');
      const allowedOrigins = [`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`];
      const isAllowedOrigin = allowedOrigins.some(o => originHeader === o || originHeader.startsWith(`${o}/`));
      if (!isAllowedOrigin) {
        sendJson(res, 403, { ok: false, error: 'Origine cross-origin refusée (protection CSRF).' });
        return;
      }
    }

    if (req.method === 'POST' && url.pathname === '/api/chat') {
      const body = await readJsonBody(req);
      const envOverride = { ...process.env };
      const provider = String(body.provider || '').trim().toLowerCase();
      if (provider && provider !== 'none') {
        envOverride.AI_PROVIDER = provider;
        if (body.model) envOverride.AI_MODEL = String(body.model).trim();
        if (body.baseUrl) envOverride.AI_BASE_URL = String(body.baseUrl).trim();
        if (body.apiKey && ENV_KEY_BY_PROVIDER[provider]) {
          envOverride[ENV_KEY_BY_PROVIDER[provider]] = String(body.apiKey).trim();
        }
      }

      const cfg = resolveAiConfig(envOverride);
      if (!cfg.enabled) {
        sendJson(res, 400, {
          ok: false,
          error: 'Aucune clé API IA active (ni dans le navigateur, ni dans .env).'
        });
        return;
      }

      const result = await generateText({
        prompt: String(body.prompt || ''),
        systemInstruction: String(body.systemInstruction || ''),
        historyTurns: Array.isArray(body.historyTurns) ? body.historyTurns.slice(-16) : [],
        temperature: 0.45,
        maxTokens: 6000,
        timeoutMs: 60000,
        tag: 'STUDIO',
        env: envOverride
      });

      if (!result.ok) {
        sendJson(res, 502, {
          ok: false,
          error: `Échec de l'appel IA (${cfg.provider}). Vérifiez votre clé API, vos crédits ou le nom du modèle.`
        });
        return;
      }
      sendJson(res, 200, { ok: true, text: result.text, model: result.model });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/save-strategy') {
      const body = await readJsonBody(req);
      const saved = [];

      if (typeof body.jsCode === 'string' && body.jsCode.trim().length > 20) {
        if (fs.existsSync(JS_TARGET)) {
          fs.copyFileSync(JS_TARGET, `${JS_TARGET}.bak`);
        }
        fs.writeFileSync(JS_TARGET, body.jsCode.trimEnd() + '\n', 'utf8');
        saved.push('strategy/my_strategy.mjs');
      }

      if (typeof body.pyCode === 'string' && body.pyCode.trim().length > 20) {
        if (fs.existsSync(PY_TARGET)) {
          fs.copyFileSync(PY_TARGET, `${PY_TARGET}.bak`);
        }
        fs.writeFileSync(PY_TARGET, body.pyCode.trimEnd() + '\n', 'utf8');
        saved.push('backtest/my_strategy_backtest.py');
      }

      if (body.notes && typeof body.notes === 'object') {
        const notesDir = path.join(ROOT, 'docs', 'project_notes');
        fs.mkdirSync(notesDir, { recursive: true });
        for (const kind of ['decisions', 'issues', 'bugs']) {
          const content = typeof body.notes[kind] === 'string' ? body.notes[kind].trim() : '';
          if (content.length < 10) continue;
          const target = path.join(notesDir, `${kind}.md`);
          if (fs.existsSync(target)) {
            fs.copyFileSync(target, `${target}.bak`);
            // Si l'IA a produit une nouvelle entrée (ne commence pas par un titre H1 "# "), on l'ajoute à la suite pour préserver l'historique !
            if (!content.startsWith('# ')) {
              const existing = fs.readFileSync(target, 'utf8').trimEnd();
              fs.writeFileSync(target, `${existing}\n\n---\n\n${content}\n`, 'utf8');
            } else {
              fs.writeFileSync(target, `${content}\n`, 'utf8');
            }
          } else {
            fs.writeFileSync(target, `${content}\n`, 'utf8');
          }
          saved.push(`docs/project_notes/${kind}.md`);
        }
      }

      if (saved.length === 0) {
        sendJson(res, 400, { ok: false, error: 'Aucun code ni note valide à enregistrer.' });
        return;
      }
      console.log(`[STUDIO] Fichier(s) enregistré(s) : ${saved.join(', ')}`);
      sendJson(res, 200, { ok: true, saved });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/selftest') {
      const result = await runSubprocess(process.execPath, [path.join(ROOT, 'cloudrun', 'selftest.mjs')], 30_000);
      sendJson(res, 200, result);
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/backtest') {
      const pyBin = process.platform === 'win32' ? 'python' : 'python3';
      const result = await runSubprocess(pyBin, [PY_TARGET], 180_000);
      sendJson(res, 200, result);
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  } catch (err) {
    sendJson(res, 500, { ok: false, error: err?.message || String(err) });
  }
});

server.listen(PORT, HOST, () => {
  const aiCfg = resolveAiConfig(process.env);
  console.log('\n🧁 ========================================================');
  console.log('   PetitGateauTrading — Atelier IA Interactif (Studio Local)');
  console.log('   ========================================================');
  console.log(`   👉 Ouvrez dans votre navigateur : http://${HOST}:${PORT}`);
  console.log(`   📄 .env chargé : ${envLoaded ? 'OUI' : 'NON (saisissez votre clé IA dans le navigateur)'}`);
  console.log(`   🤖 IA par défaut : ${aiCfg.enabled ? `${aiCfg.provider} (${aiCfg.models[0]})` : 'À configurer dans le navigateur'}`);
  console.log('   💡 Dans Google Cloud Shell : cliquez sur "Aperçu sur le Web" -> Changer de port -> ' + PORT);
  console.log('   🛑 Ctrl+C pour arrêter.\n');
});
