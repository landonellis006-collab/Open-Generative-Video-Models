import fs from 'node:fs';
import path from 'node:path';
import { validateEnvVarName } from '../shared/validation.js';
import { getSessionKey } from './sessionKeys.js';
import type { ProviderConfig } from '../shared/types.js';

function parseEnvFile(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let val = line.slice(eqIndex + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (validateEnvVarName(key).valid) {
      result[key] = val;
    }
  }
  return result;
}

export function loadLocalEnvFiles(cwd: string = process.cwd()): void {
  for (const fileName of ['.env', '.env.local']) {
    const fullPath = path.join(cwd, fileName);
    if (!fs.existsSync(fullPath)) continue;
    try {
      const parsed = parseEnvFile(fs.readFileSync(fullPath, 'utf-8'));
      for (const [key, value] of Object.entries(parsed)) {
        if (process.env[key] === undefined && value.length > 0) {
          process.env[key] = value;
        }
      }
    } catch {
      // Ignore unreadable optional env files
    }
  }
}

export function resolveProviderApiKey(config: ProviderConfig): {
  value: string | null;
  source: 'env' | 'session' | 'none';
} {
  // Prefer explicit session key if user supplied one for this session
  const sessionKey = getSessionKey(config.id);
  if (sessionKey && sessionKey.trim().length > 0) {
    return { value: sessionKey.trim(), source: 'session' };
  }

  // Validate custom env var name before reading process.env
  const check = validateEnvVarName(config.envVarName);
  if (!check.valid) {
    return { value: null, source: 'none' };
  }

  const fromEnv = process.env[config.envVarName];
  if (fromEnv && fromEnv.trim().length > 0) {
    return { value: fromEnv.trim(), source: 'env' };
  }

  return { value: null, source: 'none' };
}

export function generateEnvExample(providers: ProviderConfig[]): string {
  const lines: string[] = [
    '# ===================================================================',
    '# Open-Generative-Video-Models — Custom BYOK Environment Template',
    '# Generated dynamically from your Key Vault settings.',
    '# Copy to .env (gitignored) and paste your own API keys.',
    '# Note: LTX 2.5 is intentionally NOT used anywhere in this project.',
    '# ===================================================================',
    '',
    '# Optional server port (default: 8787)',
    'PORT=8787',
    '',
  ];

  for (const p of providers) {
    lines.push(`# ${p.displayName} (${p.modelId})`);
    if (p.baseUrl.includes('{WorkspaceId}')) {
      lines.push(`# Replace {WorkspaceId} in Key Vault or set Workspace ID: ${p.workspaceId || 'YOUR_WORKSPACE_ID'}`);
    }
    lines.push(`# Endpoint: ${p.baseUrl}`);
    lines.push(`${p.envVarName}=`);
    lines.push('');
  }

  return lines.join('\n');
}
