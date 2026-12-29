/** The document cannot be tagged with any confidence; the message is for the reader, `reason` as in the answer of POST /accessible. */
class Refused extends Error {
  constructor(message, reason = 'failed') {
    super(message);
    this.reason = reason;
  }
}

/** The second run has an error the first had not; `at`: { message, file, line } of it, or null; `hadErrors`: whether the first had others. */
class Unmarked extends Refused {
  constructor(at, hadErrors = false) {
    super(`The document typesets${hadErrors ? '' : ' without errors'}, but not once more with the marks an accessible PDF needs.`);
    this.at = at;
  }
}

module.exports = { Refused, Unmarked };
