import type { ProjectSummary } from '../api';
import { SettingsGroup, SettingsRow } from './SettingsGroup';
import Switch from './Switch';

interface Props {
  project: Pick<ProjectSummary, 'agentSync' | 'agentAccept' | 'isOwner' | 'remote'>;
  /** People sign in here (AUTH_ENABLED). */
  accounts: boolean;
  /** Assistants connect at /mcp (ALDINE_MCP). */
  connector: boolean;
  /** Assistants can be let push and pull (ALDINE_MCP_SYNC). */
  syncOffered?: boolean;
  readOnly?: boolean;
  onSetAgentAccept(on: boolean): Promise<void>;
  onSetAgentSync(on: boolean): Promise<void>;
}

/**
 * What the owner lets assistants do in this project. The accept switch shows
 * with accounts even without the connector: the server refuses an access
 * token's accept over REST by the same rule. With neither, only the stdio
 * transport can meet the rule, which the page cannot know; its operator has
 * the API call in docs/AGENT_API.md.
 */
export default function AssistantSettings({ project, accounts, connector, syncOffered = false, readOnly = false, onSetAgentAccept, onSetAgentSync }: Props) {
  const acceptOffered = accounts || connector;
  if (!acceptOffered && !syncOffered) return null;
  const locked = readOnly || !project.isOwner;
  const ownerOnly = !project.isOwner && !readOnly ? ' Only the owner can change this.' : '';
  return (
    <SettingsGroup title="Assistants">
      {acceptOffered && (
        <SettingsRow
          label="Let assistants accept suggestions"
          htmlFor="settings-agent-accept"
          hint={`When off, a person accepts each one. Assistants that can edit can still change the text directly.${ownerOnly}`}
          disabled={locked}
        >
          <Switch id="settings-agent-accept" checked={!!project.agentAccept} onChange={onSetAgentAccept} disabled={locked} testId="settings-agent-accept" />
        </SettingsRow>
      )}
      {syncOffered && (
        <SettingsRow
          label="Let assistants push and pull"
          htmlFor="settings-agent-sync"
          hint={(!project.remote
            ? 'Link a git repository first; then assistants can sync with it when you ask.'
            : `Assistants may push to and pull from ${project.remote.fullName} when asked.`) + ownerOnly}
          disabled={locked}
        >
          <Switch id="settings-agent-sync" checked={!!project.agentSync} onChange={onSetAgentSync} disabled={locked} testId="settings-agent-sync" />
        </SettingsRow>
      )}
    </SettingsGroup>
  );
}
