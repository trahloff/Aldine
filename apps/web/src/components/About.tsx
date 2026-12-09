import { useRef } from 'react';
import Modal from './Modal';
import Wordmark from './Wordmark';
import { INSTANCE } from '../instance';
import { LegalLinks, SupportLink } from './Operator';

declare const __ALDINE_VERSION__: string;
declare const __ALDINE_REV__: string;

const SOURCE_URL = 'https://github.com/trahloff/Aldine';

/**
 * AGPL section 13: anyone interacting with this instance over a network must be
 * offered the source of the version they are interacting with. That is what the
 * build stamp below is for — an operator running modified code has to point
 * SOURCE_URL at their own fork.
 */
export default function About({ onClose }: { onClose: () => void }) {
  const rev = __ALDINE_REV__;
  const source = useRef<HTMLAnchorElement>(null);
  return (
    <Modal onClose={onClose} label="About Aldine" testId="about-modal" size="s" className="about" initialFocus={source}>
      <h2 className="about__mark"><Wordmark height={26} /></h2>
      <p className="about__version" data-testid="about-version">
        Version {__ALDINE_VERSION__}{rev ? <> (<code>{rev}</code>)</> : null}
      </p>
      <p className="about__text">A slim, self-hosted LaTeX collaboration platform.</p>
      <p className="about__text about__licence">
        Licensed under the{' '}
        <a href="https://www.gnu.org/licenses/agpl-3.0.html" target="_blank" rel="noreferrer">
          GNU Affero General Public License v3
        </a>
        . You are entitled to the complete source of the version running here,
        including any changes this instance&rsquo;s operator has made to it.
      </p>
      {INSTANCE && (INSTANCE.name || INSTANCE.support) && (
        <p className="about__text" data-testid="about-operator">
          {INSTANCE.name && <>This instance is run by {INSTANCE.url ? <a href={INSTANCE.url} target="_blank" rel="noreferrer">{INSTANCE.name}</a> : INSTANCE.name}. </>}
          {INSTANCE.support && <>For help, contact <SupportLink />.</>}
        </p>
      )}
      <LegalLinks />
      <div className="modal__row">
        <button className="btn" onClick={onClose}>Close</button>
        <a
          ref={source}
          className="btn btn--primary"
          href={SOURCE_URL}
          target="_blank"
          rel="noreferrer"
          data-testid="about-source"
        >
          Get the source
        </a>
      </div>
    </Modal>
  );
}
