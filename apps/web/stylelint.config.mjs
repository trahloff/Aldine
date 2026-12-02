/** Enforces the design scales of theme.css (see stylelint/aldine.mjs). */
export default {
  plugins: ['./stylelint/aldine.mjs'],
  rules: {
    'aldine/height-scale': true,
    'aldine/spacing-scale': true,
    'aldine/font-size-token': true,
    'aldine/font-shorthand-token': true,
    'aldine/line-height-token': true,
    'aldine/radius-scale': true,
    'aldine/font-weight-scale': true,
    'aldine/no-uppercase': true,
    'aldine/no-unknown-custom-properties': true,
    'no-duplicate-selectors': true,
  },
};
