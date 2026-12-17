/** Waehrungsdeskriptor, wie ihn die API an Organisationen/Geraete ausliefert. */
export interface CurrencyDefinition {
  code: string;
  minorUnits: number;
  symbol: string;
  short: string;
  ascii: string;
  roundingStep: number;
  format: {
    decimalSeparator: string;
    groupSeparator: string;
    symbolFirst: boolean;
  };
}

export interface TaxRateOption {
  rate: number;
  labelKey: 'standard' | 'reduced' | 'special' | 'zero' | 'zeroNotTaxable' | 'exempt';
}

export type MoneyForm = 'symbol' | 'short' | 'ascii';
