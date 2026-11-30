// Shared between server code and the chore form in the browser.
export const ICONS = ["plate", "broom", "bin", "laundry", "cart", "bath", "pan", "plant"] as const;
export type ChoreIcon = (typeof ICONS)[number];

export type ChoreDraft = {
  id: number | null;
  name: string;
  icon: ChoreIcon;
  counts: number[]; // Mon..Sun
  slotNames: string[];
  memberIds: number[]; // in rotation order
  conflictIds: number[];
};
