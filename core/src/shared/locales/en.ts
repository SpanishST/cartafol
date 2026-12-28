import type { Locale } from '../i18n.ts';

/**
 * English is the reference and the fallback: its texts are the keys written in the code, listed in ../texts.ts. Only its rules are here.
 * To add a language, copy another file of this folder and follow "Add a language" in docs/en/development.md.
 */
export default {
  plural: (n) => (n === 1 ? 0 : 1),
  formatAmount: (n, sign) => `${sign}${n}`,
  dateSeparator: null,
  start: {
    space: 'Default',
    categories: [['Housing', 'Lease, energy, water, home insurance'], ['Health', 'Prescriptions, reimbursements, test results'], ['Vehicle', 'Servicing, car insurance, registration'],
      ['Bank', 'Statements, loans, savings'], ['Taxes', 'Notices, returns, duties'], ['Work', 'Contracts, payslips'], ['Family', 'Civil records, school, childcare'],
      ['Purchases', 'Receipts, warranties, manuals'], ['Other', 'Whatever fits nowhere else']],
  },
  writing: { language: 'English', illegible: '[illegible]', title: 'March electricity bill', types: 'invoice, contract, letter, statement, certificate, etc.', keys: ['total amount', 'due date'] },
  texts: {},
} satisfies Locale;
