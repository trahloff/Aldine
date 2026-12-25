import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import AssistantSettings from './AssistantSettings';

const nothing = async () => {};
const render = (over: Partial<Parameters<typeof AssistantSettings>[0]> = {}) => renderToStaticMarkup(createElement(AssistantSettings, {
  project: { agentAccept: false, isOwner: true }, accounts: false, connector: false, onSetAgentAccept: nothing, onSetAgentSync: nothing, ...over,
}));
/** The accept switch's own tag, or undefined when the row is not there. */
const accept = (html: string) => html.match(/<[a-z]+ [^>]*data-testid="settings-agent-accept"[^>]*>/)?.[0];

describe('AssistantSettings', () => {
  it('shows the accept switch with accounts and no connector: access tokens meet the rule over REST', () => {
    const tag = accept(render({ accounts: true }));
    expect(tag).toBeDefined();
    expect(tag).not.toMatch(/ disabled/);
  });

  it('shows it with the connector and no accounts', () => {
    expect(accept(render({ connector: true }))).toBeDefined();
  });

  it('is locked for anyone but the owner, and says so', () => {
    const html = render({ accounts: true, project: { agentAccept: false, isOwner: false } });
    expect(accept(html)).toMatch(/ disabled/);
    expect(html).toContain('Only the owner can change this.');
  });

  it('says nothing about assistants without accounts and without the connector', () => {
    expect(render()).toBe('');
  });

  it('offers push and pull only where the instance does', () => {
    expect(render({ accounts: true })).not.toContain('settings-agent-sync');
    expect(render({ connector: true, syncOffered: true })).toContain('settings-agent-sync');
  });
});
