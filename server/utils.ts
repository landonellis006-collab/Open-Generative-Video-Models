import crypto from 'node:crypto';
import type { ProviderConfig } from '../shared/types.js';

export function newUuid(): string {
  return crypto.randomUUID();
}

export function validateUpstreamBaseUrl(rawUrl: string): { valid: boolean; reason?: string } {
  let parsed: URL;
  try {
    // Allow {WorkspaceId} placeholder for HappyWan Model Studio template URLs
    const testUrl = rawUrl.replace(/\{WorkspaceId\}/gi, 'workspace-placeholder');
    parsed = new URL(testUrl);
  } catch {
    return { valid: false, reason: 'Base URL must be a valid URL (e.g. https://api.example.com).' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, reason: 'Only http:// and https:// URLs are allowed.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === '169.254.169.254' ||
    host === 'metadata.google.internal' ||
    host === '0.0.0.0'
  ) {
    return { valid: false, reason: 'Cloud metadata and wildcard hosts are blocked.' };
  }

  return { valid: true };
}

export function resolveBaseUrl(config: ProviderConfig): string {
  let base = config.baseUrl.trim().replace(/\/+$/, '');
  if (config.workspaceId && config.workspaceId.trim().length > 0) {
    base = base.replace(/\{WorkspaceId\}/gi, config.workspaceId.trim());
  }
  return base;
}

export function buildAuthHeaders(
  config: ProviderConfig,
  apiKey: string | null,
  extraPreviewVars = true
): { headers: Record<string, string>; previewHeaders: Record<string, string> } {
  const headerName = config.authHeaderName?.trim() || 'Authorization';
  const formatVal = (secret: string): string => {
    if (config.authScheme === 'bearer') return `Bearer ${secret}`;
    if (config.authScheme === 'custom_prefix' && config.authPrefix) {
      return `${config.authPrefix} ${secret}`;
    }
    return secret;
  };

  const envPlaceholder = extraPreviewVars ? `\${${config.envVarName}}` : '<API_KEY>';
  const previewHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    [headerName]: formatVal(envPlaceholder),
  };

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    [headerName]: formatVal(apiKey ?? envPlaceholder),
  };

  return { headers, previewHeaders };
}

export function getByPath(obj: unknown, pathExpr: string): unknown {
  if (!pathExpr || obj === null || obj === undefined) return undefined;
  const parts = pathExpr
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter(Boolean);

  let current: unknown = obj;
  for (const part of parts) {
    if (current === null || current === undefined) return undefined;
    if (Array.isArray(current)) {
      const idx = Number(part);
      if (Number.isNaN(idx)) return undefined;
      current = current[idx];
    } else if (typeof current === 'object') {
      current = (current as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return current;
}

export function setByPath(target: Record<string, unknown>, pathExpr: string, value: unknown): void {
  const parts = pathExpr.split('.').filter(Boolean);
  if (parts.length === 0) return;
  let curr: Record<string, unknown> = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') return;
    if (!curr[key] || typeof curr[key] !== 'object' || Array.isArray(curr[key])) {
      curr[key] = {};
    }
    curr = curr[key] as Record<string, unknown>;
  }
  const leaf = parts[parts.length - 1];
  if (leaf === '__proto__' || leaf === 'constructor' || leaf === 'prototype') return;
  curr[leaf] = value;
}

function shellEscapeDoubleQuotes(value: string): string {
  return value.replace(/"/g, '\\"');
}

export function formatCurlPreview(params: {
  method: 'POST' | 'GET';
  url: string;
  previewHeaders: Record<string, string>;
  body?: Record<string, unknown>;
}): string {
  const parts: string[] = [`curl -X ${params.method} "${shellEscapeDoubleQuotes(params.url)}"`];
  for (const [k, v] of Object.entries(params.previewHeaders)) {
    parts.push(`  -H "${shellEscapeDoubleQuotes(`${k}: ${v}`)}"`);
  }
  if (params.body && params.method === 'POST') {
    const json = JSON.stringify(params.body, null, 2).replace(/'/g, "'\\''");
    parts.push(`  -d '${json}'`);
  }
  return parts.join(' \\\n');
}

export function isValidRemoteVideoUrl(url: unknown): url is string {
  if (typeof url !== 'string' || !url.trim()) return false;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export function safeJsonParse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function formatErrorSnippet(err: unknown): string {
  if (err instanceof Error) return err.message.slice(0, 400);
  if (typeof err === 'string') return err.slice(0, 400);
  return 'Unknown upstream error';
}
