#!/usr/bin/env node
// Deploys this folder (Make's local-workspace layout) to Make through its SDK Apps API,
// so no VS Code extension is needed. Creates the app, connection, RPCs and modules on the
// first run and overwrites their code sections on later runs.
//
//   MAKE_API_TOKEN=<token with sdk-apps:read + sdk-apps:write> node integrations/make/deploy.mjs
//
// MAKE_ZONE defaults to eu1. The app and connection names Make assigns are kept in
// .make-origin.json next to this file; commit it so later deploys update the same app.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = dirname(fileURLToPath(import.meta.url));
const TOKEN = process.env.MAKE_API_TOKEN;
const ZONE = process.env.MAKE_ZONE || 'eu1';
const API = `https://${ZONE}.make.com/api/v2`;
const ORIGIN_FILE = join(DIR, '.make-origin.json');

if (!TOKEN) {
  console.error('Set MAKE_API_TOKEN (Make > Profile > API access, scopes sdk-apps:read and sdk-apps:write).');
  process.exit(1);
}

const manifest = JSON.parse(readFileSync(join(DIR, 'makecomapp.json'), 'utf8'));
const origin = existsSync(ORIGIN_FILE) ? JSON.parse(readFileSync(ORIGIN_FILE, 'utf8')) : {};
const read = (rel) => readFileSync(join(DIR, rel), 'utf8');

async function call(method, path, body, contentType = 'application/json') {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Token ${TOKEN}`,
      ...(body !== undefined ? { 'Content-Type': contentType } : {}),
    },
    body: body === undefined ? undefined : typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${text.slice(0, 500)}`);
  return text ? JSON.parse(text) : {};
}

const MODULE_TYPE = { trigger: 1, action: 4, search: 9, universal: 12 };
// Local code-file kind -> Make section name.
const MODULE_SECTION = {
  communication: 'api',
  staticParams: 'parameters',
  mappableParams: 'expect',
  interface: 'interface',
  samples: 'samples',
  epoch: 'epoch',
};

async function main() {
  // App
  let appName = origin.appName;
  if (!appName) {
    const { app } = await call('POST', '/sdk/apps', {
      name: 'antwork',
      label: 'Antwork',
      description: 'Draft, schedule and publish social posts to LinkedIn, Instagram, X, TikTok, YouTube, Threads and more.',
      theme: '#FF6D1F',
      language: 'en',
      countries: [],
      version: 1,
      public: false,
    });
    appName = app.name;
    console.log(`created app ${appName}`);
  }
  const v = `${encodeURIComponent(appName)}/1`;

  // Connection
  const [connKey, conn] = Object.entries(manifest.components.connection)[0];
  let connName = origin.connectionName;
  if (!connName) {
    const { appConnection } = await call('POST', `/sdk/apps/${encodeURIComponent(appName)}/connections`, {
      type: conn.connectionType,
      label: conn.label,
    });
    connName = appConnection.name;
    console.log(`created connection ${connName}`);
  }
  writeFileSync(ORIGIN_FILE, `${JSON.stringify({ zone: ZONE, appName, connectionName: connName }, null, 2)}\n`);
  for (const [kind, section] of [['communication', 'api'], ['params', 'parameters'], ['common', 'common']]) {
    if (conn.codeFiles[kind]) {
      // `common` only accepts plain JSON; the code sections take JSONC.
      const contentType = section === 'common' ? 'application/json' : 'application/jsonc';
      await call('PUT', `/sdk/apps/connections/${encodeURIComponent(connName)}/${section}`, read(conn.codeFiles[kind]), contentType);
    }
  }
  // The manifest names the connection by its local key; Make knows it by the assigned name.
  const connectionFor = (local) => (local === connKey ? connName : local);

  // Base
  // The docs list POST /base, but the live API answers 404 to it; base is set like any other
  // app section (base, groups, install, installSpec) with PUT.
  await call('PUT', `/sdk/apps/${v}/base`, read(manifest.generalCodeFiles.base), 'application/jsonc');

  // RPCs
  const { appRpcs = [] } = await call('GET', `/sdk/apps/${v}/rpcs`);
  const rpcNames = new Set(appRpcs.map((r) => r.name));
  for (const [name, rpc] of Object.entries(manifest.components.rpc)) {
    if (!rpcNames.has(name)) {
      await call('POST', `/sdk/apps/${v}/rpcs`, { name, label: rpc.label, connection: connectionFor(rpc.connection) });
      console.log(`created rpc ${name}`);
    }
    await call('PUT', `/sdk/apps/${v}/rpcs/${name}/api`, read(rpc.codeFiles.communication), 'application/jsonc');
    await call('PUT', `/sdk/apps/${v}/rpcs/${name}/parameters`, read(rpc.codeFiles.params), 'application/jsonc');
  }

  // Modules
  const { appModules = [] } = await call('GET', `/sdk/apps/${v}/modules`);
  const moduleNames = new Set(appModules.map((m) => m.name));
  for (const [name, mod] of Object.entries(manifest.components.module)) {
    const meta = {
      label: mod.label,
      description: mod.description,
      connection: connectionFor(mod.connection),
      ...(mod.actionCrud ? { crud: mod.actionCrud } : {}),
    };
    if (!moduleNames.has(name)) {
      await call('POST', `/sdk/apps/${v}/modules`, { name, typeId: MODULE_TYPE[mod.moduleType], ...meta });
      console.log(`created module ${name}`);
    } else {
      await call('PATCH', `/sdk/apps/${v}/modules/${name}`, meta);
    }
    for (const [kind, section] of Object.entries(MODULE_SECTION)) {
      const file = mod.codeFiles[kind];
      // Sections a module type does not use stay empty rather than missing.
      const body = file ? read(file) : kind === 'staticParams' || kind === 'mappableParams' ? '[]' : null;
      if (body !== null) await call('PUT', `/sdk/apps/${v}/modules/${name}/${section}`, body, 'application/jsonc');
    }
  }

  // Groups name modules, so they go after the modules exist.
  await call('PUT', `/sdk/apps/${v}/groups`, read(manifest.generalCodeFiles.groups), 'application/jsonc');

  // Icon. README.md is for us, not Make's user-facing app docs, so it is not uploaded.
  const icon = join(DIR, '../../public/icon-512.png');
  if (existsSync(icon)) await call('PUT', `/sdk/apps/${v}/icon`, new Uint8Array(readFileSync(icon)), 'image/png');

  console.log(`deployed ${appName} v1 to ${ZONE}. Open https://${ZONE}.make.com/ > Custom apps.`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
