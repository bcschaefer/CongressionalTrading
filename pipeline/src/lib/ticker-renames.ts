/**
 * Companies whose symbol changed while the company stayed the same. Without
 * this, trades in one company split across two pages. Mergers are deliberately
 * left out: shares in the acquired company were a different security.
 */
export const TICKER_RENAMES: Record<string, string> = {
  FB: 'META',
  ANTM: 'ELV',
  BRKB: 'BRK.B',
  BRKA: 'BRK.A',
  BFB: 'BF.B',
  FI: 'FISV', // traded as FI from June 2023 to November 2025
  KORS: 'CPRI',
  COH: 'TPR',
  PCLN: 'BKNG',
  HRS: 'LHX',
  BBT: 'TFC',
  UTX: 'RTX',
  WLTW: 'WTW',
  ABC: 'COR',
  RE: 'EG',
  PKI: 'RVTY',
  ADS: 'BFH',
  SQ: 'XYZ',
  BK: 'BNY',
  MMC: 'MRSH',
  DISCA: 'WBD',
  DISCK: 'WBD',
  DWDP: 'DD',
  CTL: 'LUMN',
  ETE: 'ET',
  'RDS.A': 'SHEL',
  'RDS.B': 'SHEL',
  SNE: 'SONY',
  BLL: 'BALL',
  HHC: 'HHH',
  DLPH: 'APTV',
};
