import type { ReactElement } from 'react';
import type { RemoteProviderId } from './api';

export type { RemoteProviderId } from './api';

/** What the UI needs to know about a git host. Every user-visible string in
 *  the remote dialogs comes from here, so a GitLab project never reads
 *  "pull request". The server's own list (`api.remotes()`) decides which of
 *  these are offered. */
export interface RemoteDescriptor {
  id: RemoteProviderId;
  label: string;
  icon: ReactElement;
  changeRequest: 'pull request' | 'merge request';
  tokenPlaceholder: string;
  /** Where to create a token, and which scope it needs, when there is no page to link to. */
  tokenHelp: string;
  /** The host's new-token page on the instance at `base`, scopes filled in where the host allows it; null without an instance. */
  tokenPage(base: string | undefined): string | null;
  /** Follows "Create a token on <host>" when that links to `tokenPage`. */
  tokenPageNote: string;
  /** A second kind of token the host offers, linked after the note: its page, link text and the sentence after it. */
  altTokenPage?: { page(base: string | undefined): string; label: string; note: string };
  /** A page for a token limited to one repository on the instance at `base`, where the host has one apart from `tokenPage`. */
  repoTokenPage?: { page(base: string | undefined): string; note: string };
  /** The host can be self-hosted, so connecting may take a base URL. */
  selfHosted: boolean;
  /** The connect form's toggle for an instance URL, when "Using a self-hosted <label>?" is not what people call it. */
  selfHostedQuestion?: string;
  /** No canonical instance: the connect form always asks for the URL. */
  baseUrlRequired: boolean;
  defaultBaseUrl: string;
  baseUrlPlaceholder: string;
}

/** Read and write on what Publish, push and pull requests touch; Members: read
 *  lets an organisation owner be listed in Publish. Repository access cannot
 *  be pre-filled. */
const GITHUB_FINE_GRAINED = 'name=Aldine&description=Aldine+sync&administration=write&contents=write&pull_requests=write&members=read';

const GITHUB_ICON = (
  <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor" style={{ flexShrink: 0 }} aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/></svg>
);

const GITLAB_ICON = (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" style={{ flexShrink: 0 }} aria-hidden="true"><path d="M23.955 13.587l-1.342-4.135-2.664-8.189a.455.455 0 0 0-.867 0L16.418 5.45H7.582L4.919 1.263a.455.455 0 0 0-.867 0L1.386 9.452.044 13.587a.924.924 0 0 0 .331 1.023L12 23.054l11.625-8.443a.92.92 0 0 0 .33-1.024"/></svg>
);

/* A tea cup: neither Gitea's nor Forgejo's logo, so neither project's mark is misused for the other. */
const GITEA_ICON = (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }} aria-hidden="true"><path d="M4 9h12v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V9Z"/><path d="M16 11h1.5a2.5 2.5 0 0 1 0 5H16"/><path d="M8 3c0 1.5 1 1.5 1 3M12 3c0 1.5 1 1.5 1 3"/></svg>
);

export const REMOTES: Record<RemoteProviderId, RemoteDescriptor> = {
  github: {
    id: 'github',
    label: 'GitHub',
    icon: GITHUB_ICON,
    changeRequest: 'pull request',
    tokenPlaceholder: 'GitHub token',
    tokenHelp: 'Create one on GitHub under Settings → Developer settings → Personal access tokens: a fine-grained token with Administration, Contents and Pull requests: read and write, or a classic token with the repo scope.',
    // Fine-grained by default: a classic repo token reaches every repository of the account and all its organisations.
    tokenPage: (base) => `${base || 'https://github.com'}/settings/personal-access-tokens/new?${GITHUB_FINE_GRAINED}`,
    tokenPageNote: ', a fine-grained token with its permissions filled in. Set Resource owner to the account or organisation your papers will live under and Repository access to All repositories; the token works for that owner only. An organisation may have to allow fine-grained tokens or approve this one.',
    altTokenPage: {
      page: (base) => `${base || 'https://github.com'}/settings/tokens/new?scopes=repo&description=Aldine`,
      label: 'use a classic token with the repo scope',
      note: ', which works for your account and every organisation you belong to.',
    },
    repoTokenPage: { page: (base) => `${base || 'https://github.com'}/settings/personal-access-tokens/new`, note: ', choose only this repository and give it Contents: read and write.' },
    selfHosted: true,
    selfHostedQuestion: 'Using GitHub Enterprise Server?',
    baseUrlRequired: false,
    defaultBaseUrl: 'https://github.com',
    baseUrlPlaceholder: 'https://github.example.edu',
  },
  gitlab: {
    id: 'gitlab',
    label: 'GitLab',
    icon: GITLAB_ICON,
    changeRequest: 'merge request',
    tokenPlaceholder: 'GitLab token (needs api scope)',
    tokenHelp: 'Create one on your GitLab under Settings → Access tokens, with the api scope.',
    tokenPage: (base) => `${base || 'https://gitlab.com'}/-/user_settings/personal_access_tokens?name=Aldine&scopes=api`,
    tokenPageNote: ' with the api scope already ticked.',
    selfHosted: true,
    baseUrlRequired: false,
    defaultBaseUrl: 'https://gitlab.com',
    baseUrlPlaceholder: 'https://gitlab.example.org',
  },
  gitea: {
    id: 'gitea',
    label: 'Gitea / Forgejo',
    icon: GITEA_ICON,
    changeRequest: 'pull request',
    tokenPlaceholder: 'Gitea or Forgejo token (read:user, write:repository, write:user)',
    tokenHelp: 'Create one on your instance under Settings → Applications → Manage access tokens, with read:user and write:repository; publishing a project as a new repository also needs write:user. Codeberg runs Forgejo.',
    tokenPage: (base) => (base ? `${base}/user/settings/applications` : null),
    tokenPageNote: ' under Manage access tokens, with read:user and write:repository; publishing a project as a new repository also needs write:user.',
    selfHosted: true,
    baseUrlRequired: true,
    defaultBaseUrl: 'https://codeberg.org',
    baseUrlPlaceholder: 'https://codeberg.org',
  },
};

export const REMOTE_IDS = Object.keys(REMOTES) as RemoteProviderId[];

export function isRemoteProviderId(v: unknown): v is RemoteProviderId {
  return typeof v === 'string' && v in REMOTES;
}

export function remoteDescriptor(id: RemoteProviderId): RemoteDescriptor {
  return REMOTES[id];
}

/** An instance URL fit for a link: http(s) only, without a trailing slash or
 *  the API path a pasted swagger URL carries; null for anything else. */
export function instanceBase(raw: string | undefined): string | null {
  let u: URL;
  try { u = new URL((raw || '').trim()); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  return `${u.origin}${u.pathname.replace(/\/+$/, '').replace(/\/api\/v[134]$/, '')}`;
}

/** "merge request" → "Merge request", for the start of a sentence-case string. */
export function sentence(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** What a push sends, in the words History uses: checkpoints, or commits on a project that commits by hand. */
export function pushSummary(info: { pending: number; ahead: number | null }, manual: boolean, host: string): string {
  const things = (n: number) => manual ? (n === 1 ? 'commit' : 'commits') : (n === 1 ? 'saved checkpoint' : 'saved checkpoints');
  const files = (n: number) => `${n} ${n === 1 ? 'file' : 'files'}`;
  if (info.pending > 0) {
    const named = manual
      ? `Your message names the edits not yet committed (${files(info.pending)}).`
      : `Your message names only the edits not yet saved as a checkpoint (${files(info.pending)}).`;
    if (!info.ahead) return named;
    return info.ahead === 1 ? `${named} The ${things(1)} before them goes as it is.` : `${named} The ${info.ahead} ${things(info.ahead)} before them go as they are.`;
  }
  if (info.ahead == null) return `Pushes the ${things(2)} ${host} does not have yet.`;
  if (info.ahead === 0) return `Nothing new to push: ${host} has every ${manual ? 'commit' : 'saved checkpoint'}.`;
  return `Pushes ${info.ahead} ${things(info.ahead)} to ${host}.`;
}
