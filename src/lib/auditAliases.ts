import type { AliasCategory } from './schema';

export interface SuggestedAlias {
  category: AliasCategory;
  rawText: string;
  canonicalName: string;
}

/**
 * Unconfirmed spelling-variant suggestions extracted from the Phase 0 audit of the 3 workbooks.
 * NEVER auto-merged — user explicitly loads and confirms each one in Masters -> Aliases.
 */
export const PHASE0_ALIAS_SUGGESTIONS: SuggestedAlias[] = [
  // People / Parties
  { category: 'party', rawText: 'siraj', canonicalName: 'Seraj Mistry' },
  { category: 'party', rawText: 'sieaj', canonicalName: 'Seraj Mistry' },
  { category: 'party', rawText: 'siraj mistry', canonicalName: 'Seraj Mistry' },
  { category: 'party', rawText: 'binus', canonicalName: 'Binsu Tudu' },
  { category: 'party', rawText: 'binush', canonicalName: 'Binsu Tudu' },
  { category: 'party', rawText: 'binus tudu', canonicalName: 'Binsu Tudu' },
  { category: 'party', rawText: 'raysen', canonicalName: 'Raysan Hembrom' },
  { category: 'party', rawText: 'ray san hembrom', canonicalName: 'Raysan Hembrom' },
  { category: 'party', rawText: 'mefesul', canonicalName: 'Mafizul Islam' },
  { category: 'party', rawText: 'mofesul', canonicalName: 'Mafizul Islam' },
  { category: 'party', rawText: 'mafijul', canonicalName: 'Mafizul Islam' },
  { category: 'party', rawText: 'khursad', canonicalName: 'Khurshad Ansari' },
  { category: 'party', rawText: 'khurasad', canonicalName: 'Khurshad Ansari' },
  { category: 'party', rawText: 'kamaruddin', canonicalName: 'Kamruddin JCB' },
  { category: 'party', rawText: 'kamrudding', canonicalName: 'Kamruddin JCB' },
  { category: 'party', rawText: 'ravindar', canonicalName: 'Ravinder (Fiori)' },
  { category: 'party', rawText: 'rabindar', canonicalName: 'Ravinder (Fiori)' },
  { category: 'party', rawText: 'parween', canonicalName: 'Parveen Pump' },
  { category: 'party', rawText: 'prawin', canonicalName: 'Parveen Pump' },
  { category: 'party', rawText: 'praweenn', canonicalName: 'Parveen Pump' },
  { category: 'party', rawText: 'aijt', canonicalName: 'Ajit Pandit' },
  { category: 'party', rawText: 'ajhani', canonicalName: 'Anjani Munshi' },
  { category: 'party', rawText: 'babulu', canonicalName: 'Babulal' },
  { category: 'party', rawText: 'bablu', canonicalName: 'Babulal' },
  // Sites
  { category: 'site', rawText: 'pakuriya', canonicalName: 'Pakuria' },
  { category: 'site', rawText: 'pokharia', canonicalName: 'Pakuria' },
  { category: 'site', rawText: 'amarapara', canonicalName: 'Amrapara' },
  { category: 'site', rawText: 'amrapra', canonicalName: 'Amrapara' },
  { category: 'site', rawText: 'mahespur', canonicalName: 'Maheshpur' },
  { category: 'site', rawText: 'shahargram', canonicalName: 'Sahargram' },
  { category: 'site', rawText: 'shargram', canonicalName: 'Sahargram' },
  { category: 'site', rawText: 'ganchuwa', canonicalName: 'Gunchuwa' },
  { category: 'site', rawText: 'murgadanga', canonicalName: 'Murgadangal' },
  { category: 'site', rawText: 'murga dangal', canonicalName: 'Murgadangal' },
  { category: 'site', rawText: 'tasaria', canonicalName: 'Tasariya' },
  { category: 'site', rawText: 'bestupur', canonicalName: 'Bistupur' },
  { category: 'site', rawText: 'podera', canonicalName: 'Podra' },
  // Work types
  { category: 'work_type', rawText: 'guardwell', canonicalName: 'Guard Wall' },
  { category: 'work_type', rawText: 'guardwel', canonicalName: 'Guard Wall' },
  { category: 'work_type', rawText: 'gurdwel', canonicalName: 'Guard Wall' },
  { category: 'work_type', rawText: 'pulia', canonicalName: 'Culvert (Puliya)' },
  { category: 'work_type', rawText: 'fury', canonicalName: 'Fiori' },
  { category: 'work_type', rawText: 'furu', canonicalName: 'Fiori' },
  { category: 'work_type', rawText: 'rangdari', canonicalName: 'Rangbazi' },
  // Vehicles
  { category: 'asset', rawText: 'o963', canonicalName: '0963' },
  { category: 'asset', rawText: '963', canonicalName: '0963' },
];
