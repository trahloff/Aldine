/**
 * Mock indexes for the reference check (89-reference-check.spec.ts):
 * Crossref under /crossref, DBLP under /dblp, plus the arXiv id and the
 * OpenAlex DOI paths the check asks. Returns true when it answered.
 */
let busyCalls = 0;

const work = (o) => ({ status: 'ok', message: { type: 'journal-article', ...o } });

const CROSSREF_DOIS = {
  // the entry names John Smith; the record has another first author
  '10.5555/real.200': work({ DOI: '10.5555/real.200', title: ['Robust Estimation of Real Things'], author: [{ family: 'Garcia', given: 'Maria' }, { family: 'Chen', given: 'Li' }], issued: { 'date-parts': [[2020, 3]] }, 'container-title': ['Journal of Real Results'] }),
  // the entry's biblatex date says 2019; the record says 2021
  '10.5555/date.2019': work({ DOI: '10.5555/date.2019', title: ['Dates in Bibliographies'], author: [{ family: 'Okafor', given: 'Ngozi' }], issued: { 'date-parts': [[2021]] }, 'container-title': ['Journal of Dates'] }),
  '10.5555/busy.429': work({ DOI: '10.5555/busy.429', title: ['A Paper Behind a Rate Limit'], author: [{ family: 'Patel', given: 'Ravi' }], issued: { 'date-parts': [[2018]] }, 'container-title': ['Patience Letters'] }),
};

export function refcheckMock(url, send) {
  const p = url.pathname;
  if (p.startsWith('/crossref/works/')) {
    const doi = decodeURIComponent(p.slice('/crossref/works/'.length)).toLowerCase();
    // the first request for this DOI is refused once, as Crossref does under load
    if (doi === '10.5555/busy.429' && busyCalls++ === 0) { send(429, { status: 'error', message: 'slow down' }, { 'retry-after': '1' }); return true; }
    const rec = CROSSREF_DOIS[doi];
    if (rec) send(200, rec);
    else send(404, 'Resource not found.');
    return true;
  }
  if (p === '/crossref/works') {
    const q = url.searchParams.get('query.bibliographic') || '';
    const items = /struktur/i.test(q)
      ? [{ DOI: '10.5555/akustik.1', title: ['Über die Struktur der Geräuschmessung'], author: [{ family: 'Müller', given: 'Jörg' }], issued: { 'date-parts': [[2010]] }, 'container-title': ['Zeitschrift für Akustik'], type: 'journal-article' }]
      : [];
    send(200, { status: 'ok', message: { items } });
    return true;
  }
  // doi.org's registration-agency lookup: none of these DOIs is registered anywhere
  if (p.startsWith('/ra/')) { send(200, [{ DOI: decodeURIComponent(p.slice(4)), status: 'DOI does not exist' }]); return true; }
  if (p.startsWith('/dblp/')) { send(200, { result: { hits: { '@total': '0' } } }); return true; }
  if (p.startsWith('/works/doi:')) { send(404, 'not found'); return true; }
  if (p === '/api/query' && url.searchParams.get('id_list') === 'hep-th/9901001') {
    send(200, '<?xml version="1.0"?>\n<feed><title>arXiv Query</title><entry><id>http://arxiv.org/abs/hep-th/9901001v1</id><title>The Large N Limit of Superconformal Field Theories</title><published>1999-01-04T00:00:00Z</published><author><name>Juan Maldacena</name></author></entry></feed>');
    return true;
  }
  return false;
}
