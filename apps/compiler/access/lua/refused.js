/** The document cannot be tagged with any confidence; the message is for the reader, `reason` as in the answer of POST /accessible. */
class Refused extends Error {
  constructor(message, reason = 'failed') {
    super(message);
    this.reason = reason;
  }
}

/** The second run has an error where the first had none; `at`: { message, file, line } of TeX's first one, or null. */
class Unmarked extends Refused {
  constructor(at) {
    super('The document typesets without errors, but not once more with the marks an accessible PDF needs.');
    this.at = at;
  }
}

module.exports = { Refused, Unmarked };
